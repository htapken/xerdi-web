import { Index } from '../model/ops';
import type { Diagram, Domain } from '../model/types';

export interface Column { id: number; name: string; domain: Domain; comment?: string; autoNumber?: boolean }
export type Action = 'cascade' | 'setNull' | 'noAction';
export interface ForeignKey { columns: number[]; references: number; onDelete: Action; onUpdate: Action }
export interface Relation {
  id: number; name: string; comment?: string; columns: Column[]; primaryKey: number[]; foreignKeys: ForeignKey[]; unique: number[][];
}
export interface Schema { name: string; comment?: string; relations: Relation[] }

export interface MapOptions {
  /** letzter auszuführender Schritt, 1–7 (6 = n-stellige Beziehungen, 7 = mehrwertige Attribute) */
  lastStep?: number;
  /** künstliche Schlüssel „ID“ für Entitäten ohne Primärschlüssel */
  autoKeys?: boolean;
  /**
   * Strikte Integrität (im Original nicht vorhanden): UNIQUE für Fremdschlüssel aus 1:1-Beziehungen und
   * für Schlüsselkandidaten, NOT NULL nur, wenn die Entität mit dem Fremdschlüssel total teilnimmt.
   */
  strict?: boolean;
  /** abgeleitete Attribute nicht als Spalten anlegen (im Original nicht vorhanden) */
  skipDerived?: boolean;
  /** Groß-/Kleinschreibung bei Namenskonflikten ignorieren */
  foldCase?: boolean;
  /** minimaler Primärschlüssel für n-stellige Beziehungen, an denen eine Entität mehrfach teilnimmt */
  exactKeys?: boolean;
}

const INT32: Domain = { datatype: 'integer', params: { precision: 32 }, notNull: false, enumeration: [] };

/**
 * Überführt ein ER-Diagramm ohne Generalisierungen nach dem Algorithmus von Elmasri und Navathe
 * in ein relationales Schema. Wie im Original sind die Schritte 6 und 7 vertauscht.
 */
export function toRelational(d: Diagram, { lastStep = 7, autoKeys = false, strict = false, skipDerived = false, foldCase = false, exactKeys = false }: MapOptions = {}): Schema {
  const ix = new Index(d);
  let last = 0;
  for (const o of [...d.nodes, ...d.edges, ...d.rules]) last = Math.max(last, o.id);
  const newId = () => ++last;

  // ---- Attributmengen
  const A = (i: number) => ix.attribute(i);
  const kids = (i: number) => ix.attributesOf(i).filter((a) => !skipDerived || !A(a).derived);
  const complex = (i: number) => ix.isComplex(i);
  const single = (i: number) => kids(i).filter((a) => !A(a).multivalued);
  const simple = (i: number): number[] => kids(i).flatMap((a) => (complex(a) ? simple(a) : [a]));
  const normal = (i: number): number[] => single(i).flatMap((a) => (complex(a) ? normal(a) : [a]));
  const nonKey = (i: number): number[] => single(i).filter((a) => A(a).key !== 'primary').flatMap((a) => (complex(a) ? nonKey(a) : [a]));
  const keyOf = (i: number): number[] => single(i).flatMap((a) => (complex(a) ? (A(a).key === 'primary' ? normal(a) : keyOf(a)) : A(a).key === 'primary' ? [a] : []));
  const multivalued = (i: number): number[] => kids(i).flatMap((a) => (A(a).multivalued ? [a] : complex(a) ? multivalued(a) : []));
  const sorted = (a: number[]) => [...new Set(a)].sort((x, y) => x - y);

  // ---- Beziehungen
  const entities = d.nodes.filter((n) => n.kind === 'entity');
  const rels = d.nodes.filter((n) => n.kind === 'relationship');
  const parts = new Map(rels.map((r) => [r.id, ix.participants(r.id)]));

  const allIdentifying = (e: number): number[] => {
    const n = ix.nodes.get(e);
    if (n?.kind !== 'entity' || !n.weak) return [];
    return rels.filter((r) => {
      const own = parts.get(r.id)!.filter((p) => p.entity === e);
      return r.identifying && own.length === 1 && own[0].total && parts.get(r.id)!.every((p) => p.entity === e || p.cardinality === '1');
    }).map((r) => r.id);
  };
  const othersOf = (r: number, e: number) => parts.get(r)!.map((p) => p.entity).filter((x) => x !== e);
  const cyclingWith = (r: number, e: number, r0: number, seen: number[]): boolean =>
    !seen.includes(r) && (r === r0 || othersOf(r, e).some((p) => allIdentifying(p).some((r2) => cyclingWith(r2, p, r0, [...seen, r]))));
  const cycling = (r: number, e: number) => othersOf(r, e).some((p) => allIdentifying(p).some((r2) => cyclingWith(r2, p, r, [])));
  const identifying = new Map(entities.map((e) => [e.id, allIdentifying(e.id).filter((r) => !cycling(r, e.id))]));
  const parents = (e: number) => {
    const ids = new Set((identifying.get(e) ?? []).flatMap((r) => othersOf(r, e)));
    return entities.filter((x) => ids.has(x.id)).map((x) => x.id);
  };
  /** Entität, die durch die Beziehung identifiziert wird */
  const identifiedBy = (r: number) => parts.get(r)!.find((p) => identifying.get(p.entity)?.includes(r))?.entity;

  // ---- Spalten
  const text = (s: string) => (s ? { comment: s } : {});
  const column = (i: number): Column => { const a = A(i); return { id: i, name: a.name, domain: a.domain, ...text(a.description) }; };
  const columns = (ids: number[]) => sorted(ids).map(column);
  const keyColumns = (e: number, withParents: boolean): Column[] => {
    const pk = keyOf(e), ps = parents(e);
    return [
      ...(autoKeys && !pk.length && !ps.length
        ? [{ id: e, name: 'ID', comment: 'Automatically created ID', domain: { ...INT32, notNull: true }, autoNumber: true }] : []),
      ...columns(pk),
      ...(withParents ? ps.flatMap((p) => foreignColumns(p, true, parentRole(e, p))) : []),
    ];
  };
  /** Rollenname der Entität `p` in der Beziehung, über die sie `e` identifiziert */
  const parentRole = (e: number, p: number) => (identifying.get(e) ?? []).flatMap((r) => parts.get(r)!).find((x) => x.entity === p)?.edge.role;
  /** Ein Rollenname unterscheidet Fremdschlüssel auf dieselbe Relation, etwa Vorgesetzter_PersNr. */
  const foreignColumns = (e: number, notNull = true, role?: string): Column[] => foreignBase(e, notNull).map((c) => (role ? { ...c, name: `${role}_${c.name}` } : c));
  const foreignBase = (e: number, notNull: boolean): Column[] => {
    const pk = keyOf(e), ps = parents(e);
    return [
      ...(autoKeys && !pk.length && !ps.length ? [{ id: newId(), name: 'ID', domain: { ...INT32, notNull } }] : []),
      ...sorted(pk).map((i) => {
        const { name, domain: { datatype, params } } = A(i);
        return { id: newId(), name, domain: { datatype, params, notNull, enumeration: [] } };
      }),
      ...ps.flatMap((p) => foreignColumns(p, notNull, parentRole(e, p))),
    ];
  };
  const ids = (c: Column[]) => c.map((x) => x.id);
  const fk = (c: Column[], references: number, onDelete: Action = 'cascade'): ForeignKey => ({ columns: ids(c), references, onDelete, onUpdate: 'cascade' });

  /** Schlüsselkandidaten (key = true) als UNIQUE-Bedingungen, nur im strikten Modus */
  const candidates = (owner: number): number[][] =>
    !strict ? [] : single(owner).flatMap((a) => (A(a).key === 'candidate' ? [complex(a) ? sorted(normal(a)) : [a]] : complex(a) && A(a).key === 'none' ? candidates(a) : [])).filter((u) => u.length);

  const out: Relation[] = [];
  const byId = new Map<number, Relation>();
  const create = (r: Relation) => { out.push(r); byId.set(r.id, r); };
  const extend = (i: number, c: Column[], f?: ForeignKey, unique?: number[]) => {
    const r = byId.get(i)!;
    r.columns.push(...c);
    if (f) r.foreignKeys.push(f);
    if (unique?.length) r.unique.push(unique);
  };
  const isMany = (p: { cardinality: string }) => p.cardinality !== '1';
  const typeOf = (r: number): 0 | 3 | 4 | 5 | 6 => {
    const p = parts.get(r)!;
    if (p.length < 2) return 0;
    if (p.length > 2) return 6;
    return (3 + p.filter(isMany).length) as 3 | 4 | 5;
  };
  /** Teilnahme, deren Relation den Fremdschlüssel einer 1:1- oder 1:N-Beziehung aufnimmt, zuerst */
  const ordered = (r: number) => {
    const [a, b] = parts.get(r)!;
    return (typeOf(r) === 3 ? a.total : isMany(a)) ? [a, b] : [b, a];
  };

  // Schritt 1: starke Entitäten
  if (lastStep >= 1) for (const e of entities) if (!e.weak) {
    const pk = keyColumns(e.id, true);
    create({ id: e.id, name: e.name, ...text(e.description), columns: [...pk, ...columns(nonKey(e.id))], primaryKey: ids(pk), foreignKeys: [], unique: candidates(e.id) });
  }
  // Schritt 2: schwache Entitäten
  if (lastStep >= 2) for (const e of entities) if (e.weak) {
    const fks = parents(e.id).map((p) => { const c = foreignColumns(p, true, parentRole(e.id, p)); return { c, f: fk(c, p) }; });
    const pk = [...keyColumns(e.id, false), ...fks.flatMap((x) => x.c)];
    create({ id: e.id, name: e.name, ...text(e.description), columns: [...pk, ...columns(nonKey(e.id))], primaryKey: ids(pk), foreignKeys: fks.map((x) => x.f), unique: candidates(e.id) });
  }
  // Schritte 3–6: Beziehungen. Identifizierende steuern nur noch ihre Attribute bei.
  for (const step of [3, 4, 5, 6] as const) if (lastStep >= step) for (const r of rels) if (typeOf(r.id) === step) {
    const owner = identifiedBy(r.id), own = columns(normal(r.id));
    if (owner !== undefined) { extend(owner, own); continue; }
    if (step <= 4) {
      const [e1, e2] = ordered(r.id);
      const notNull = strict ? e1.total : e1.total || e2.total;
      const c = foreignColumns(e2.entity, notNull, e2.edge.role);
      extend(e1.entity, [...c, ...own], fk(c, e2.entity, notNull ? 'noAction' : 'setNull'), strict && step === 3 ? ids(c) : undefined);
      continue;
    }
    const fks = parts.get(r.id)!.map((p) => { const c = foreignColumns(p.entity, true, p.edge.role); return { p, c, f: fk(c, p.entity) }; });
    const many = fks.filter((x) => isMany(x.p));
    // Nimmt eine Entität mehrfach teil, zählt das Original alle ihre Fremdschlüssel zum Primärschlüssel;
    // exakt sind nur die der Teilnahmen mit Kardinalität ≠ 1.
    const inKey = !many.length ? fks.slice(0, 1) : exactKeys || step === 5 ? many : [...new Set(many.flatMap((m) => fks.filter((x) => x.p.entity === m.p.entity)))];
    const pk = inKey.flatMap((x) => ids(x.c));
    // (…,1) an einer n-stelligen Beziehung: Jede Entität kommt höchstens einmal vor.
    const once = strict && step === 6 ? fks.filter((x) => ix.range(x.p.edge).max === 1).map((x) => ids(x.c)).filter((u) => u.length && u.join() !== pk.join()) : [];
    create({ id: r.id, name: r.name, ...text(r.description), columns: [...fks.flatMap((x) => x.c), ...own], primaryKey: pk, foreignKeys: fks.map((x) => x.f), unique: [...candidates(r.id), ...once] });
  }
  // Schritt 7: mehrwertige Attribute
  if (lastStep >= 7) {
    const wanted = new Set([...entities, ...rels.filter((r) => typeOf(r.id) > 0)].flatMap((x) => multivalued(x.id)));
    for (const a of d.nodes) if (a.kind === 'attribute' && wanted.has(a.id)) {
      const owner = ix.ownerOf(a.id)!;
      let target = owner, key: Column[];
      if (ix.kind(owner) === 'relationship') {
        const t = typeOf(owner);
        target = identifiedBy(owner) ?? (t === 3 || t === 4 ? ordered(owner)[0].entity : owner);
      }
      if (ix.kind(target) === 'entity') key = foreignColumns(target);
      else {
        const p = parts.get(target)!, many = p.filter(isMany);
        key = (p.length === 2 ? p : many.length ? many : p.slice(0, 1)).flatMap((x) => foreignColumns(x.entity, true, x.edge.role));
      }
      const own = columns(complex(a.id) ? simple(a.id) : [a.id]);
      const all = [...key, ...own];
      create({ id: a.id, name: a.name, ...text(a.description), columns: all, primaryKey: ids(all), foreignKeys: [fk(key, target)], unique: [] });
    }
  }

  resolve(out, foldCase);
  for (const r of out) resolve(r.columns, foldCase);
  return { name: d.name, ...text(d.description), relations: out };
}

/** Nummeriert gleichnamige Einträge durch (name_1, name_2, …), bis alle Namen eindeutig sind. */
function resolve(items: { name: string }[], fold: boolean) {
  const key = (s: string) => (fold ? s.toLowerCase() : s);
  for (;;) {
    const groups = new Map<string, number>();
    for (const i of items) groups.set(key(i.name), (groups.get(key(i.name)) ?? 0) + 1);
    if (groups.size === items.length) return;
    const n = new Map<string, number>();
    const next = items.map((i) => {
      const k = key(i.name);
      if (groups.get(k)! < 2) return i.name;
      n.set(k, (n.get(k) ?? 0) + 1);
      return `${i.name}_${n.get(k)}`;
    });
    items.forEach((i, j) => { i.name = next[j]; });
  }
}

/** Relationenschema in Lehrbuchschreibweise: R(_a_, b, ↑c) */
export interface SchemaLine { name: string; columns: { name: string; key: boolean; foreign?: string }[] }
export function schemaLines(s: Schema): SchemaLine[] {
  const names = new Map(s.relations.map((r) => [r.id, r.name]));
  return s.relations.map((r) => ({
    name: r.name,
    columns: r.columns.map((c) => {
      const f = r.foreignKeys.find((x) => x.columns.includes(c.id));
      return { name: c.name, key: r.primaryKey.includes(c.id), ...(f ? { foreign: names.get(f.references) ?? '?' } : {}) };
    }),
  }));
}
