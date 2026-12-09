import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Ip,
  Res,
  UseGuards,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { InjectRedis } from '@nestjs-modules/ioredis';
import type { Response } from 'express';
import { createHash } from 'crypto';
import Redis from 'ioredis';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ChartsService, type ChartInput } from './charts.service';
import { DataSourcesService } from '../data-sources/data-sources.service';

// Застосовуємо один Guard на весь контролер
@UseGuards(JwtAuthGuard)
@Controller('charts')
export class ChartsController {
  constructor(private readonly chartsService: ChartsService) {}

  @Get()
  async findAll(
    @Req() req: any,
    @Query('dashboardId') dashboardId?: string, // Видалили queryUserId
  ) {
    // Передаємо orgId з токена
    return this.chartsService.findAll(req.user.orgId, dashboardId);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    return this.chartsService.findOne(id, req.user.orgId);
  }

  @Post()
  async create(@Body() body: ChartInput, @Req() req: any) {
    return this.chartsService.create(body, req.user.orgId);
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() body: ChartInput,
    @Req() req: any,
  ) {
    return this.chartsService.update(id, body, req.user.orgId);
  }

  @Patch(':id')
  async patch(
    @Param('id') id: string,
    @Body() body: ChartInput,
    @Req() req: any,
  ) {
    return this.chartsService.update(id, body, req.user.orgId);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Req() req: any) {
    const role = req.user.role;
    
    // БЕЗПЕКА: Жорстка перевірка ролі на бекенді
    if (role !== 'ADMIN' && role !== 'ANALYST') {
      throw new ForbiddenException('Тільки адміністратор або аналітик можуть видаляти графіки');
    }

    // Передаємо id графіка та id організації (для ізоляції даних)
    await this.chartsService.remove(id, req.user.orgId);
    return { success: true, message: 'Графік видалено' };
  }

}

@Controller('public/charts')
export class PublicChartsController {
  private readonly PUBLIC_CHART_TTL_SECONDS = 60 * 60;
  private readonly PUBLIC_CHART_LOAD_LIMIT = 1;

  constructor(
    private readonly chartsService: ChartsService,
    private readonly dataSourcesService: DataSourcesService,
    @InjectRedis()
    private readonly redis: Redis,
  ) {}

  @Get(':id')
  async findPublicChart(
    @Param('id') id: string,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new BadRequestException('ID графіка має бути валідним UUID');
    }

    const ipHash = createHash('sha256')
      .update(ipAddress || 'unknown')
      .digest('hex');
    const loadKey = `public-chart-load:${id}:${ipHash}`;
    const ipCountKey = `public-chart-load-count:${id}:${ipHash}`;
    const countKey = `public-chart-load-count:${id}`;
    const cacheKey = `public-chart-cache:${id}`;

    const loadAllowed = await this.redis.set(
      loadKey,
      '1',
      'EX',
      this.PUBLIC_CHART_TTL_SECONDS,
      'NX',
    );

    if (loadAllowed !== 'OK') {
      const remainingSeconds = await this.redis.ttl(loadKey);
      const retryAfterSeconds =
        remainingSeconds > 0 ? remainingSeconds : this.PUBLIC_CHART_TTL_SECONDS;

      response.setHeader('Retry-After', retryAfterSeconds.toString());
      response.setHeader('X-RateLimit-Limit', this.PUBLIC_CHART_LOAD_LIMIT.toString());
      response.setHeader('X-RateLimit-Remaining', '0');
      response.setHeader('X-RateLimit-Reset', retryAfterSeconds.toString());
      const ipLoads = await this.redis.get(ipCountKey);

      throw new HttpException(
        {
          message: 'Ліміт завантажень вичерпано',
          currentLoads: Number(ipLoads) || 1,
          limit: this.PUBLIC_CHART_LOAD_LIMIT,
          retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const ipLoads = await this.redis.incr(ipCountKey);
    if (ipLoads === 1) {
      await this.redis.expire(ipCountKey, this.PUBLIC_CHART_TTL_SECONDS);
    }

    const totalLoads = await this.redis.incr(countKey);
    if (totalLoads === 1) {
      await this.redis.expire(countKey, this.PUBLIC_CHART_TTL_SECONDS);
    }

    let publicChart: Record<string, unknown> | null = null;
    const cachedChart = await this.redis.get(cacheKey);

    if (cachedChart) {
      try {
        publicChart = JSON.parse(cachedChart) as Record<string, unknown>;
      } catch {
        await this.redis.del(cacheKey);
      }
    }

    if (!publicChart) {
      publicChart = await this.loadPublicChart(id);
      await this.redis.set(
        cacheKey,
        JSON.stringify(publicChart),
        'EX',
        this.PUBLIC_CHART_TTL_SECONDS,
      );
    }

    response.setHeader('X-RateLimit-Limit', this.PUBLIC_CHART_LOAD_LIMIT.toString());
    response.setHeader('X-RateLimit-Remaining', '0');
    response.setHeader(
      'X-RateLimit-Reset',
      this.PUBLIC_CHART_TTL_SECONDS.toString(),
    );

    return {
      ...publicChart,
      currentLoads: ipLoads,
      totalLoads,
      rateLimit: {
        limit: this.PUBLIC_CHART_LOAD_LIMIT,
        remaining: 0,
        resetInSeconds: this.PUBLIC_CHART_TTL_SECONDS,
      },
    };
  }

  private async loadPublicChart(id: string): Promise<Record<string, unknown>> {
    const chart = await this.chartsService.findPublicOne(id);
    const sourceIds = Array.isArray(chart.sourceIds)
      ? chart.sourceIds
      : chart.sourceId
        ? [chart.sourceId]
        : [];

    if (sourceIds.length === 0) {
      throw new BadRequestException('Графік не має джерел даних');
    }

    const sources = await Promise.all(
      sourceIds.map((sourceId: string) =>
        this.dataSourcesService.findOne(sourceId),
      ),
    );

    const publicData: Record<string, any[]> = {};
    await Promise.all(
      sources.map(async (source) => {
        if (source.type === 'csv' || source.type === 'google_sheets') {
          publicData[source.id] =
            await this.dataSourcesService.getPublicSourceData(source.id);
        }
      }),
    );

    return {
      chart,
      sources: sources.map((source) => ({
        id: source.id,
        name: source.name,
        type: source.type,
        status: source.status,
        urlOrPath: source.urlOrPath,
        visibleFields: source.visibleFields,
        hiddenFields: source.hiddenFields,
      })),
      publicData,
    };
  }
}