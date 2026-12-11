import type { Repository } from 'typeorm';
import { DashboardEntity } from './dashboard.entity';
import { DashboardsService } from './dashboards.service';

describe('DashboardsService dashboard order', () => {
  const repository = {
    create: jest.fn((dashboard) => dashboard),
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(async (dashboard) => dashboard),
  };
  const service = new DashboardsService(
    repository as unknown as Repository<DashboardEntity>,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates dashboards with the requested order', async () => {
    const dashboard = await service.create(
      {
        id: '550e8400-e29b-41d4-a716-446655440000',
        dashboardOrder: 3,
      },
      '550e8400-e29b-41d4-a716-446655440001',
    );

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ dashboardOrder: 3 }),
    );
    expect(dashboard.dashboardOrder).toBe(3);
  });

  it('updates and returns dashboard order', async () => {
    const existing = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      organizationId: '550e8400-e29b-41d4-a716-446655440001',
      dashboardOrder: 1,
    };
    repository.findOne.mockResolvedValue(existing);

    const updated = await service.update(
      existing.id,
      { dashboardOrder: 4 },
      existing.organizationId,
    );

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ dashboardOrder: 4 }),
    );
    expect(updated.dashboardOrder).toBe(4);
  });

  it('returns dashboard order in dashboard lists', async () => {
    const dashboards = [
      {
        id: '550e8400-e29b-41d4-a716-446655440000',
        dashboardOrder: 2,
      },
    ];
    repository.find.mockResolvedValue(dashboards);

    const result = await service.findAll('550e8400-e29b-41d4-a716-446655440001');

    expect(repository.find).toHaveBeenCalledWith({
      where: { organizationId: '550e8400-e29b-41d4-a716-446655440001' },
      order: { dashboardOrder: 'ASC', id: 'ASC' },
    });
    expect(result[0].dashboardOrder).toBe(2);
  });
});
