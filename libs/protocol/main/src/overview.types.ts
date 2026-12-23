export type OverviewPriority = 'unknown' | 'needs_input' | 'failure' | 'ready';
export type OverviewSourceName = 'people' | 'providers' | 'integrations' | 'spending' |
  'memory' | 'publication' | 'routines';
export type OverviewAction = 'check_status' | 'review_tools' | 'view_invitation_links' | 'view_evidence';

export interface OverviewRow {
  id: string;
  source: OverviewSourceName;
  priority: OverviewPriority;
  eventAt: string | null;
  action: OverviewAction;
  href: string;
  affectedPeople?: string;
}

export interface OverviewSource {
  name: OverviewSourceName;
  status: 'current' | 'applying' | 'unavailable';
  checkedAt: string;
}

export interface OverviewReply {
  rows: OverviewRow[];
  next: string | null;
  allClear: boolean;
  sources: OverviewSource[];
  viewer: unknown;
  capabilities: unknown;
}
