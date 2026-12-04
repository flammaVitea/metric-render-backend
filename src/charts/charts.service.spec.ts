import type { Repository } from 'typeorm';
import { ChartEntity } from './chart.entity';
import { ChartsService } from './charts.service';

describe('ChartsService limits', () => {
  const repository = {
    create: jest.fn((chart) => chart),
    save: jest.fn(async (chart) => chart),
    findOne: jest.fn(),
  };
  const service = new ChartsService(
    repository as unknown as Repository<ChartEntity>,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('parses numeric input and converts empty limits to null when creating', async () => {
    await service.create(
      {
        id: '550e8400-e29b-41d4-a716-446655440000',
        dashboardId: '550e8400-e29b-41d4-a716-446655440001',
        minLimit: '1.25',
        maxLimit: '',
      },
      '550e8400-e29b-41d4-a716-446655440002',
    );

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ minLimit: 1.25, maxLimit: null }),
    );
  });

  it('normalizes updated limits and permits clearing them', async () => {
    const existing = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      organizationId: '550e8400-e29b-41d4-a716-446655440002',
      type: 'bar',
      sourceIds: [],
      minLimit: 1,
      maxLimit: 2,
    };
    repository.findOne.mockResolvedValue(existing);

    await service.update(
      existing.id,
      { minLimit: '', maxLimit: '3.5' },
      existing.organizationId,
    );

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ minLimit: null, maxLimit: 3.5 }),
    );
  });
});
