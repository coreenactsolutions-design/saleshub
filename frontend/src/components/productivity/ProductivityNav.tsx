import { NavLink } from 'react-router-dom';
import {
  Activity, ArrowLeftRight, BarChart3, BellRing, Calendar, CheckSquare, FileStack,
  History, Kanban, LayoutList, Mail, MessageSquare, PhoneCall, RefreshCw, Settings,
  SlidersHorizontal, StickyNote, UserCheck, UserPlus, Users, Video,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';

const ITEMS = [
  { to: '/tasks', label: 'Overview', icon: LayoutList, perm: 'tasks:read', end: true },
  { to: '/tasks/my', label: 'My Tasks', icon: CheckSquare, perm: 'tasks:read' },
  { to: '/tasks/team', label: 'Team Tasks', icon: Users, perm: 'tasks:read', anyPerms: ['tasks:view_team', 'tasks:view_all'] },
  { to: '/tasks/assigned-by-me', label: 'Assigned by Me', icon: UserPlus, perm: 'tasks:assign' },
  { to: '/tasks/all', label: 'All Tasks', icon: LayoutList, perm: 'tasks:read' },
  { to: '/tasks/board', label: 'Task Board', icon: Kanban, perm: 'tasks:read' },
  { to: '/tasks/calendar', label: 'Task Calendar', icon: Calendar, perm: 'tasks:read' },
  { to: '/tasks/recurring', label: 'Recurring Tasks', icon: RefreshCw, perm: 'tasks:read' },
  { to: '/tasks/templates', label: 'Task Templates', icon: FileStack, perm: 'tasks:read', anyPerms: ['tasks:view_all', 'workflows:write', 'tenants:write'] },
  { to: '/activities', label: 'All Activities', icon: Activity, perm: 'activities:read', end: true },
  { to: '/activities/calls', label: 'Calls', icon: PhoneCall, perm: 'activities:read' },
  { to: '/activities/meetings', label: 'Meetings', icon: Video, perm: 'activities:read' },
  { to: '/activities/emails', label: 'Emails', icon: Mail, perm: 'activities:read' },
  { to: '/activities/whatsapp', label: 'WhatsApp', icon: MessageSquare, perm: 'activities:read' },
  { to: '/activities/notes-documents', label: 'Notes & Documents', icon: StickyNote, perm: 'activities:read' },
  { to: '/leads/allocation', label: 'Lead Allocation', icon: UserCheck, perm: 'leads:read', anyPerms: ['leads:assign', 'leads:bulk_assign'] },
  { to: '/leads/transfer', label: 'Lead Transfer', icon: ArrowLeftRight, perm: 'leads:read', anyPerms: ['leads:transfer', 'leads:bulk_transfer'] },
  { to: '/leads/allocation-rules', label: 'Auto Allocation Rules', icon: SlidersHorizontal, perm: 'leads:read', anyPerms: ['leads:rules', 'tenants:write'] },
  { to: '/leads/allocation-history', label: 'Allocation History', icon: History, perm: 'leads:read', anyPerms: ['leads:bulk_assign', 'leads:transfer', 'leads:bulk_transfer', 'leads:rules'] },
  { to: '/tasks/reports', label: 'Reports & Analytics', icon: BarChart3, perm: 'reports:read' },
  { to: '/tasks/reminders', label: 'Reminders & Escalations', icon: BellRing, perm: 'tasks:read', anyPerms: ['workflows:read', 'tasks:view_team', 'tasks:view_all'] },
  { to: '/tasks/settings', label: 'Settings', icon: Settings, perm: 'tasks:read', anyPerms: ['tasks:view_all', 'workflows:write', 'tenants:write'] },
];

export function ProductivityNav() {
  const { can } = useAuth();
  const visible = ITEMS.filter(
    (item) => can(item.perm) && (!item.anyPerms?.length || item.anyPerms.some((p) => can(p))),
  );

  return (
    <div
      className="flex items-center gap-1 overflow-x-auto pb-2 mb-5"
      style={{ borderBottom: '1px solid var(--line)' }}
    >
      {visible.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                isActive ? 'bg-[var(--ink)] text-[var(--surface)]' : 'text-[var(--ink-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--ink)]'
              }`
            }
          >
            <Icon size={13.5} />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </div>
  );
}
