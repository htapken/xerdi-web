import type { Tool } from '../state/store';

/** Werkzeugsymbole in der Zeichensprache der Diagramme statt allgemeiner Icons */
export function Glyph({ name, size = 22 }: { name: Exclude<Tool, 'select' | 'hand'> | 'weak' | 'identifying' | 'multivalued' | 'derived' | 'key' | 'total' | 'crowRelationship'; size?: number }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  const body = {
    entity: <rect x="3" y="6.5" width="18" height="11" />,
    weak: <><rect x="2.5" y="5.5" width="19" height="13" /><rect x="5.5" y="8.5" width="13" height="7" /></>,
    relationship: <path d="M12 5 22 12 12 19 2 12Z" />,
    identifying: <><path d="M12 4 23 12 12 20 1 12Z" /><path d="M12 8 17.5 12 12 16 6.5 12Z" /></>,
    attribute: <ellipse cx="12" cy="12" rx="9.5" ry="6" />,
    multivalued: <><ellipse cx="12" cy="12" rx="10.5" ry="7.5" /><ellipse cx="12" cy="12" rx="7.3" ry="4.3" /></>,
    derived: <ellipse cx="12" cy="12" rx="9.5" ry="6" strokeDasharray="3 2.6" />,
    key: <><ellipse cx="12" cy="11" rx="9.5" ry="6.5" /><path d="M8 13h8" /></>,
    relationshipEdge: <><path d="M2 17h20" /><path d="M9 13V5l3.2 8V5" transform="translate(1.4 0)" strokeWidth="1.4" /></>,
    crowRelationship: <><path d="M2 12h20" /><path d="M22 7.5 16.5 12l5.5 4.5M6 8.5v7" /></>,
    generalization: <><circle cx="12" cy="9.5" r="4.5" /><path d="M12 5V1.5M9 13l-4 8M15 13l4 8" /></>,
    specializationEdge: <><path d="M12 2v20" /><path d="M7 8v3.5a5 5 0 0 0 10 0V8" /></>,
    category: <><circle cx="12" cy="12" r="6" /><path d="M9.8 9.2v3a2.2 2.2 0 0 0 4.4 0v-3" strokeWidth="1.3" /><path d="M8.5 7 5 2M15.5 7 19 2M12 18v4.5" /></>,
    total: <path d="M2 10h20M2 14h20" />,
  }[name];
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...s}>{body}</svg>;
}
