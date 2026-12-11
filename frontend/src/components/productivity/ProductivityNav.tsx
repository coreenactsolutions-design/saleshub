import { NavLink } from 'react-router-dom';
import {
  Activity, ArrowLeftRight, BarChart3, Calendar, CheckSquare, Kanban,
  PhoneCall, RefreshCw, Settings, Users, UserCheck, Workflow, LayoutList,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';

const ITEMS = [
  { to: '/tasks', label: 'Overview', icon: LayoutList, perm: 'tasks:read', end: true },
  { to: '/tasks/my', label: 'My Tasks', icon: CheckSquare, perm: 'tasks:read' },
  { to: '/tasks/team', label: 'Team Tasks', icon: Users, perm: 'tasks:view_team' },
  { to: '/tasks/board', label: 'Task Board', icon: Kanban, perm: 'tasks:read' },
  { to: '/tasks/calendar', label: 'Calendar', icon: Calendar, perm: 'tasks:read' },
  { to: '/activities', label: 'Activity Timeline', icon: Activity, perm: 'activities:read', end: true },
  { to: '/activities/calls-meetings', label: 'Calls & Meetings', icon: PhoneCall, perm: 'activities:read' },
  { to: '/leads/allocation', label: 'Lead Allocation', icon: UserCheck, perm: 'leads:read' },
  { to: '/leads/transfer', label: 'Lead Transfer', icon: ArrowLeftRight, perm: 'leads:read' },
  { to: '/tasks/recurring', label: 'Recurring Tasks', icon: RefreshCw, perm: 'tasks:read' },
  { to: '/tasks/automation', label: 'Automation Rules', icon: Workflow, perm: 'workflows:read' },
  { to: '/tasks/reports', label: 'Reports & Analytics', icon: BarChart3, perm: 'reports:read' },
  { to: '/tasks/settings', label: 'Module Settings', icon: Settings, perm: 'tasks:read' },
];

export function ProductivityNav() {
  const { can } = useAuth();
  const visible = ITEMS.filter((item) => can(item.perm) || (item.perm === 'tasks:view_team' && can('tasks:view_all')));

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
