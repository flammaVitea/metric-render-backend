import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUUID } from 'class-validator';
import { v7 as uuidv7 } from 'uuid';
import { ChartEntity } from './chart.entity';

export type ChartInput = Omit<
  Partial<ChartEntity>,
  'minLimit' | 'maxLimit' | 'sourceNames' | 'sourceYFields'
> & {
  sourceId?: string;
  sourceNames?: Record<string, string>;
  sourceYFields?: Record<string, string>;
  minLimit?: unknown;
  maxLimit?: unknown;
};

@Injectable()
export class ChartsService {
  constructor(
    @InjectRepository(ChartEntity)
    private readonly chartsRepository: Repository<ChartEntity>,
  ) {}

  private parseLimit(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }

  private normalizeStringMap(
    value: unknown,
    fieldName: string,
  ): Record<string, string> {
    if (value === undefined) return {};
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException(`${fieldName} має бути об'єктом рядків`);
    }
    const entries = Object.entries(value);
    if (entries.some(([, item]) => typeof item !== 'string')) {
      throw new BadRequestException(`${fieldName} має бути об'єктом рядків`);
    }
    return Object.fromEntries(entries);
  }

  private isStringMap(value: unknown): value is Record<string, string> {
    return (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.values(value).every((item) => typeof item === 'string')
    );
  }

  private normalizeSourceIds(payload: ChartInput, chartType?: string): string[] {
    let ids: string[] = [];
    if (Array.isArray(payload.sourceIds) && payload.sourceIds.length > 0) {
      ids = payload.sourceIds.filter(Boolean);
    } else if (payload.sourceId) {
      ids = [payload.sourceId];
    }
    if (ids.some((id) => !isUUID(id, 'all'))) {
      throw new BadRequestException('ID має бути валідним UUID');
    }
    // Для кругових графіків залишаємо тільки перше джерело
    if ((chartType === 'pie' || chartType === 'doughnut') && ids.length > 1) {
      ids = [ids[0]];
    }
    return ids;
  }

  private formatChartResponse(chart: ChartEntity) {
    return {
      ...chart,
      sourceIds: Array.isArray(chart.sourceIds) ? chart.sourceIds : [],
      sourceNames: this.isStringMap(chart.sourceNames) ? chart.sourceNames : {},
      sourceYFields: this.isStringMap(chart.sourceYFields)
        ? chart.sourceYFields
        : {},
      sourceId:
        Array.isArray(chart.sourceIds) && chart.sourceIds.length > 0
          ? chart.sourceIds[0]
          : undefined,
    };
  }

  // ЗМІНЕНО: Використовуємо organizationId замість userId
  async findAll(organizationId: string, dashboardId?: string) {
    const where: Record<string, string> = { organizationId }; // Обов'язково фільтруємо за організацією
    if (dashboardId) where.dashboardId = dashboardId;

    const charts = await this.chartsRepository.find({ where });
    return charts.map((c) => this.formatChartResponse(c));
  }

  // ЗМІНЕНО: Використовуємо organizationId
  async findOne(id: string, organizationId: string) {
    const chart = await this.chartsRepository.findOne({ where: { id, organizationId } });
    if (!chart) {
      throw new NotFoundException(`Графік з id "${id}" не знайдено`);
    }
    return this.formatChartResponse(chart);
  }

  // Створення залишається майже без змін, бо ви вже передавали organizationId
  async create(payload: ChartInput, organizationId: string) {
    const id = payload.id ?? uuidv7();
    if (!isUUID(id, 'all')) {
      throw new BadRequestException('ID має бути валідним UUID');
    }
    if (!payload.dashboardId || !isUUID(payload.dashboardId, 'all')) {
      throw new BadRequestException('ID дашборда має бути валідним UUID');
    }

    const type = payload.type ?? 'bar';
    const sourceIds = this.normalizeSourceIds(payload, type);

    const entity = this.chartsRepository.create({
      id,
      dashboardId: payload.dashboardId!,
      sourceIds,
      sourceNames: this.normalizeStringMap(
        payload.sourceNames,
        'sourceNames',
      ),
      sourceYFields: this.normalizeStringMap(
        payload.sourceYFields,
        'sourceYFields',
      ),
      section: payload.section ?? null,
      title: payload.title ?? 'Новий графік',
      type,
      xAxisField: payload.xAxisField ?? null,
      yAxisField: payload.yAxisField ?? null,
      color: payload.color ?? '#1890ff',
      organizationId: organizationId, // Прив'язка до організації
      refreshInterval: payload.refreshInterval ?? null,
      minLimit: this.parseLimit(payload.minLimit),
      maxLimit: this.parseLimit(payload.maxLimit),
    });

    const saved = await this.chartsRepository.save(entity);
    return this.formatChartResponse(saved);
  }

  // ЗМІНЕНО: Оновлення перевіряє organizationId
  async update(id: string, payload: ChartInput, organizationId: string) {
    const existing = await this.chartsRepository.findOne({ where: { id, organizationId } });
    if (!existing) {
      throw new NotFoundException(`Графік з id "${id}" не знайдено`);
    }

    const nextType = payload.type ?? existing.type;

    if (payload.dashboardId !== undefined) existing.dashboardId = payload.dashboardId;
    
    if (payload.sourceIds !== undefined || payload.sourceId !== undefined) {
      existing.sourceIds = this.normalizeSourceIds(payload, nextType);
    } else if (nextType === 'pie' && existing.sourceIds.length > 1) {
      existing.sourceIds = [existing.sourceIds[0]];
    }

    if (payload.sourceNames !== undefined) {
      existing.sourceNames = this.normalizeStringMap(
        payload.sourceNames,
        'sourceNames',
      );
    }
    if (payload.sourceYFields !== undefined) {
      existing.sourceYFields = this.normalizeStringMap(
        payload.sourceYFields,
        'sourceYFields',
      );
    }

    if (payload.section !== undefined) existing.section = payload.section;
    if (payload.title !== undefined) existing.title = payload.title;
    if (payload.type !== undefined) existing.type = payload.type;
    if (payload.xAxisField !== undefined) existing.xAxisField = payload.xAxisField;
    if (payload.yAxisField !== undefined) existing.yAxisField = payload.yAxisField;
    if (payload.color !== undefined) existing.color = payload.color;
    if (payload.refreshInterval !== undefined) existing.refreshInterval = payload.refreshInterval;
    if (payload.minLimit !== undefined) existing.minLimit = this.parseLimit(payload.minLimit);
    if (payload.maxLimit !== undefined) existing.maxLimit = this.parseLimit(payload.maxLimit);

    const saved = await this.chartsRepository.save(existing);
    return this.formatChartResponse(saved);
  }

  async remove(id: string, organizationId: string): Promise<void> {
    // Спочатку знаходимо графік, гарантуючи, що він належить поточній організації
    const chart = await this.chartsRepository.findOne({ 
      where: { id, organizationId } 
    });

    if (!chart) {
      throw new NotFoundException('Графік не знайдено або він не належить вашій організації');
    }

    // Видаляємо знайдений запис
    await this.chartsRepository.remove(chart);
  }

}