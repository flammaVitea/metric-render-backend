import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('charts')
export class ChartEntity {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'dashboard_id', type: 'uuid' })
  dashboardId: string;

  @Column({
    name: 'source_ids',
    type: 'jsonb',
    default: () => "'[]'::jsonb",
  })
  sourceIds: string[];

  @Column({
    name: 'source_names',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  sourceNames: Record<string, string>;

  @Column({
    name: 'source_y_fields',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  sourceYFields: Record<string, string>;

  @Column({ type: 'text', nullable: true })
  section: string | null;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'text' })
  type: string;

  @Column({ name: 'x_axis_field', type: 'text', nullable: true })
  xAxisField: string | null;

  @Column({ name: 'y_axis_field', type: 'text', nullable: true })
  yAxisField: string | null;

  @Column({ type: 'text', nullable: true })
  color: string | null;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: 'refresh_interval', type: 'int', nullable: true })
  refreshInterval: number | null;

  @Column({ name: 'min_limit', type: 'double precision', nullable: true })
  minLimit: number | null;

  @Column({ name: 'max_limit', type: 'double precision', nullable: true })
  maxLimit: number | null;
}
