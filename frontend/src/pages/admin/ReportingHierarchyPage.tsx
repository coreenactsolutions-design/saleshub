import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, GitBranch, ShieldCheck, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { Avatar, Badge, Spinner, useToast } from '@/components/ui/Primitives';

interface TreeNode {
  user_id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  employee_code?: string | null;
  designation?: string | null;
  department?: string | null;
  branch_location?: string | null;
  role_name: string;
  account_status: string;
  manager_id?: string | null;
  children: TreeNode[];
}

function OrgBranch({ node, depth = 0 }: { node: TreeNode; depth?: number }) {
  const [open, setOpen] = useState(depth < 2);
  const hasChildren = node.children.length > 0;
  return (
    <div className={depth > 0 ? 'ml-6 pl-4 border-l' : ''} style={{ borderColor: 'var(--line-strong)' }}>
      <div className="card p-3 mb-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {hasChildren ? (
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen((o) => !o)}>
              {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button>
          ) : (
            <span className="w-[28px] shrink-0" />
          )}
          <Avatar name={node.full_name} src={node.avatar_url} size={38} />
          <div className="min-w-0">
            <Link to={`/admin/users/${node.user_id}`} className="font-semibold text-[13.5px] hover:underline truncate block">
              {node.full_name}
            </Link>
            <div className="text-[11.5px] muted truncate">
              {[node.designation || node.role_name, node.department, node.branch_location].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasChildren && <Badge value="info" label={`${node.children.length} direct`} />}
          <Badge value={node.account_status} />
        </div>
      </div>
      {hasChildren && open && node.children.map((ch) => <OrgBranch key={ch.user_id} node={ch} depth={depth + 1} />)}
    </div>
  );
}

export default function ReportingHierarchyPage() {
  const toast = useToast();
  const [nodes, setNodes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ data: { nodes: any[] } }>('/rbac/hierarchy');
      setNodes(res.data.nodes ?? []);
    } catch (err: any) {
      toast.push(err?.message ?? 'Failed to load reporting hierarchy', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const byId = new Map<string, TreeNode>();
  nodes.forEach((n) => byId.set(n.user_id, { ...n, children: [] }));
  const roots: TreeNode[] = [];
  byId.forEach((node) => {
    if (node.manager_id && node.manager_id !== node.user_id && byId.has(node.manager_id)) {
      byId.get(node.manager_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <GitBranch size={22} color="var(--brand)" /> Reporting Hierarchy & Org Tree
          </h1>
          <p className="text-[13px] muted mt-0.5">
            Live reporting chains driving approval routing, escalations, and team data visibility scopes.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/admin/users" className="btn btn-secondary btn-sm"><Users size={14} /> User Master</Link>
          <Link to="/admin/roles" className="btn btn-secondary btn-sm"><ShieldCheck size={14} /> Authorization Matrix</Link>
        </div>
      </div>

      {loading ? (
        <Spinner label="Building org tree…" />
      ) : (
        <div className="card p-5 alt-list">
          {roots.map((root) => <OrgBranch key={root.user_id} node={root} />)}
        </div>
      )}
    </div>
  );
}
