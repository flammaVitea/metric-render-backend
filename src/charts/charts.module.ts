import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChartEntity } from './chart.entity';
import { ChartsController } from './charts.controller';
import { PublicChartsController } from './charts.controller';
import { ChartsService } from './charts.service';
import { DataSourcesModule } from '../data-sources/data-sources.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([ChartEntity]),
    DataSourcesModule,
  ],
  controllers: [ChartsController, PublicChartsController],
  providers: [ChartsService],
})
export class ChartsModule {}
