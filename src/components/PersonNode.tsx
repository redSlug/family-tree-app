import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Pic } from './Pic';
import { birthShort, lifespan } from '../lib';
import type { NodeRole } from '../layout';
import type { Person } from '../types';

export interface PersonNodeData extends Record<string, unknown> {
  person: Person;
  color: string;
  role: NodeRole;
  hasParents: boolean;
  collapsed: boolean;
  selected: boolean;
  isRoot: boolean;
  sourceCount: number;
  onToggle: (id: string) => void;
  onPhoto: (id: string) => void;
}

export type PersonFlowNode = Node<PersonNodeData, 'person'>;

export function PersonNode({ data }: NodeProps<PersonFlowNode>) {
  const { person: p, color, role, hasParents, collapsed, selected, isRoot, sourceCount, onToggle, onPhoto } = data;
  const classes = [
    'person-node',
    selected ? 'is-selected' : '',
    p.confidence === 'potential' ? 'is-potential' : '',
    role !== 'direct' ? `is-${role}` : '',
    p.redacted ? 'is-redacted' : '',
    isRoot ? 'is-root' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} style={{ borderLeftColor: color }}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      {p.portraitSrc && (
        <button
          className="pn-photo nodrag nopan"
          title="View photo"
          aria-label={`View photo of ${p.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onPhoto(p.id);
          }}
        >
          <Pic path={p.portraitSrc} quiet alt="" loading="lazy" />
        </button>
      )}
      <div className="pn-text">
      <div className="pn-name" title={p.name}>
        {p.name}
      </div>
      <div className="pn-meta">
        <span
          title={
            p.birth?.country
              ? `Born in ${[p.birth.state, p.birth.country].filter(Boolean).join(', ')}`
              : 'Birthplace country not recorded'
          }
        >
          {[lifespan(p), birthShort(p)].filter(Boolean).join(' · ')}
        </span>
        {p.confidence === 'potential' && (
          <span className="pn-badge pn-potential" title="Potential – not yet confirmed">
            ?
          </span>
        )}
        {!!p.flags?.length && (
          <span className="pn-badge pn-verify" title={`${p.flags.length} thing(s) to verify`}>
            !
          </span>
        )}
        {sourceCount > 0 && (
          <span className="pn-badge pn-src" title={`${sourceCount} source image(s)`}>
            {sourceCount} 🖼
          </span>
        )}
      </div>
      </div>
      {hasParents && (
        <button
          className="pn-toggle nodrag nopan"
          style={{ borderColor: color, color }}
          title={collapsed ? 'Show ancestors' : 'Hide ancestors'}
          aria-label={collapsed ? 'Show ancestors' : 'Hide ancestors'}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(p.id);
          }}
        >
          {collapsed ? '+' : '–'}
        </button>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}
