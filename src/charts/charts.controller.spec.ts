import { HttpStatus } from '@nestjs/common';
import type Redis from 'ioredis';
import { PublicChartsController } from './charts.controller';
import { ChartsService } from './charts.service';
import { DataSourcesService } from '../data-sources/data-sources.service';
import { DataSourceEntity } from '../data-sources/data-source.entity';

describe('PublicChartsController rate limit', () => {
  const chartId = '550e8400-e29b-41d4-a716-446655440000';
  const sourceId = '550e8400-e29b-41d4-a716-446655440001';

  const chartsService = {
    findPublicOne: jest.fn(),
  } as unknown as ChartsService;

  const dataSourcesService = {
    findOne: jest.fn(),
    getPublicSourceData: jest.fn(),
  } as unknown as DataSourcesService;

  const redis = {
    set: jest.fn(),
    get: jest.fn(),
    del: jest.fn(),
    incr: jest.fn(),
    expire: jest.fn(),
    ttl: jest.fn(),
  } as unknown as Redis;

  const response = {
    setHeader: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (chartsService.findPublicOne as jest.Mock).mockResolvedValue({
      id: chartId,
      sourceIds: [sourceId],
      title: 'Public chart',
    });
    (dataSourcesService.findOne as jest.Mock).mockResolvedValue({
      id: sourceId,
      name: 'Public source',
      type: 'csv',
      status: 'active',
      urlOrPath: 'uploads/org/source.csv',
      visibleFields: ['name'],
      hiddenFields: [],
    } as DataSourceEntity);
    (dataSourcesService.getPublicSourceData as jest.Mock).mockResolvedValue([
      { name: 'Alice' },
    ]);
  });

  it('allows one public chart load and caches its response', async () => {
    (redis.set as jest.Mock).mockResolvedValueOnce('OK').mockResolvedValueOnce('OK');
    (redis.incr as jest.Mock).mockResolvedValue(1);
    (redis.expire as jest.Mock).mockResolvedValue(1);
    (redis.get as jest.Mock).mockResolvedValue(null);

    const controller = new PublicChartsController(
      chartsService,
      dataSourcesService,
      redis,
    );

    const result = await controller.findPublicChart(
      chartId,
      '127.0.0.1',
      response as never,
    );

    expect(result.rateLimit).toEqual({
      limit: 1,
      remaining: 0,
      resetInSeconds: 3600,
    });
    expect(result.totalLoads).toBe(1);
    expect(response.setHeader).toHaveBeenCalledWith(
      'X-RateLimit-Limit',
      '1',
    );
  });

  it('returns 429 with Retry-After for repeated loads from one IP', async () => {
    (redis.set as jest.Mock).mockResolvedValue(null);
    (redis.ttl as jest.Mock).mockResolvedValue(1800);

    const controller = new PublicChartsController(
      chartsService,
      dataSourcesService,
      redis,
    );

    await expect(
      controller.findPublicChart(chartId, '127.0.0.1', response as never),
    ).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });

    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '1800');
  });
});
