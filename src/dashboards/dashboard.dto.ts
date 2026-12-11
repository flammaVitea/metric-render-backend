import { DashboardEntity } from './dashboard.entity';

export type DashboardUpdateDto = Partial<
  Pick<
    DashboardEntity,
    'name' | 'sectionOrder' | 'chartsOrder' | 'dashboardOrder'
  >
>;
