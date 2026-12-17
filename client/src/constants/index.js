import { LayoutDashboard, Phone, Users, Contact, Megaphone, KanbanSquare, History, Disc3, CalendarClock, Briefcase, Landmark, UserCog, Activity, BarChart3, Bell, Settings } from 'lucide-react';

/** Navigation; each item is shown only when the user has ANY of its permissions. */
export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, any: ['dashboard.view'] },
  { to: '/dialer', label: 'Dialer', icon: Phone, any: ['calls.make'] },
  { to: '/leads', label: 'Leads', icon: Users, any: ['leads.view_own', 'leads.view_team', 'leads.view_all'] },
  { to: '/contacts', label: 'Contacts', icon: Contact, any: ['contacts.view', 'contacts.manage'] },
  { to: '/campaigns', label: 'Campaigns', icon: Megaphone, any: ['campaigns.view'] },
  { to: '/pipeline', label: 'Sales Pipeline', icon: KanbanSquare, any: ['leads.view_own', 'leads.view_team', 'leads.view_all'] },
  { to: '/call-history', label: 'Call History', icon: History, any: ['calls.view_own', 'calls.view_team', 'calls.view_all'] },
  { to: '/recordings', label: 'Call Recordings', icon: Disc3, any: ['recordings.view_own', 'recordings.view_team', 'recordings.view_all'] },
  { to: '/follow-ups', label: 'Follow-ups', icon: CalendarClock, any: ['followups.manage_own', 'followups.view_team', 'followups.view_all'] },
  { to: '/consultations', label: 'Consultations', icon: Briefcase, any: ['consultations.view'] },
  { to: '/schemes', label: 'Funding Schemes', icon: Landmark, any: ['schemes.view'] },
  { to: '/employees', label: 'Employees', icon: UserCog, any: ['employees.view', 'employees.manage'] },
  { to: '/monitoring', label: 'Live Monitoring', icon: Activity, any: ['monitoring.view'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, any: ['reports.view_own', 'reports.view_team', 'reports.view_all'] },
  { to: '/notifications', label: 'Notifications', icon: Bell, any: [] },
  { to: '/settings', label: 'Settings', icon: Settings, any: ['settings.view'] },
];

export const CALL_STATE_LABEL = {
  idle: 'Idle', initiating: 'Initiating', ringing: 'Ringing', connected: 'Connected', on_hold: 'On hold', ending: 'Ending',
  completed: 'Completed', busy: 'Busy', unanswered: 'Unanswered', failed: 'Failed',
};
export const ACTIVE_STATES = ['initiating', 'ringing', 'connected', 'on_hold', 'ending'];

export const STATUS_TONE = {
  connected: 'green', completed: 'green', available: 'green', active: 'green', granted: 'green', approved: 'green', received: 'green', verified: 'green',
  ringing: 'amber', initiating: 'amber', on_hold: 'amber', ending: 'amber', pending: 'amber', after_call_work: 'amber', paused: 'amber', scheduled: 'amber', break: 'amber', lunch: 'amber', meeting: 'amber', requested: 'amber', draft: 'slate', open: 'amber',
  busy: 'red', unanswered: 'red', failed: 'red', revoked: 'red', cancelled: 'red', inactive: 'red', rejected: 'red', overdue: 'red', exhausted: 'red', do_not_call: 'red',
  on_call: 'blue', in_progress: 'blue', submitted: 'blue', offline: 'slate', archived: 'slate', unknown: 'slate', completed_campaign: 'slate', required: 'slate', not_required: 'slate',
};

export const AGENT_STATUS_OPTIONS = [
  { value: 'available', label: 'Available' }, { value: 'busy', label: 'Busy' }, { value: 'break', label: 'Break' },
  { value: 'lunch', label: 'Lunch' }, { value: 'meeting', label: 'Meeting' },
];

export const COUNTRY_CODES = [
  { code: 'IN', dial: '+91', name: 'India' }, { code: 'AE', dial: '+971', name: 'UAE' }, { code: 'US', dial: '+1', name: 'USA/Canada' },
  { code: 'GB', dial: '+44', name: 'United Kingdom' }, { code: 'SG', dial: '+65', name: 'Singapore' }, { code: 'NP', dial: '+977', name: 'Nepal' },
  { code: 'BD', dial: '+880', name: 'Bangladesh' }, { code: 'LK', dial: '+94', name: 'Sri Lanka' }, { code: 'AU', dial: '+61', name: 'Australia' },
];

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
export const REG_STATUSES = ['registered', 'not_registered', 'in_progress', 'unknown'];
