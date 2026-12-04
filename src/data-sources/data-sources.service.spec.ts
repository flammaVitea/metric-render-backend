import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { DataSourceEntity } from './data-source.entity';
import { DataSourcesService } from './data-sources.service';

describe('DataSourcesService Google Sheets', () => {
  let service: DataSourcesService;

  beforeEach(() => {
    service = new DataSourcesService({} as Repository<DataSourceEntity>);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('builds a CSV export URL from a spreadsheet link', () => {
    expect(
      service.buildGoogleSheetsCsvUrl(
        'https://docs.google.com/spreadsheets/d/sheet-id/edit#gid=123',
      ),
    ).toBe(
      'https://docs.google.com/spreadsheets/d/sheet-id/export?format=csv&gid=123',
    );
  });

  it('defaults to the first sheet when the link has no gid', () => {
    expect(
      service.buildGoogleSheetsCsvUrl(
        'https://docs.google.com/spreadsheets/d/sheet-id/edit?usp=sharing',
      ),
    ).toBe(
      'https://docs.google.com/spreadsheets/d/sheet-id/export?format=csv&gid=0',
    );
  });

  it('reads and sanitizes CSV rows from Google Sheets', async () => {
    const spreadsheetUrl =
      'https://docs.google.com/spreadsheets/d/sheet-id/edit#gid=123';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('name,value\nAlice,=1+1\n', {
        headers: { 'content-type': 'text/csv' },
      }),
    );
    jest.spyOn(service, 'findOne').mockResolvedValue({
      type: 'google_sheets',
      urlOrPath: spreadsheetUrl,
    } as DataSourceEntity);

    await expect(service.getSourceData('source-id', 'org-id')).resolves.toEqual([
      { name: 'Alice', value: "'=1+1" },
    ]);
  });

  it('rejects HTML responses instead of parsing them as CSV', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('<html></html>', {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
    );

    await expect(
      service.readGoogleSheetData(
        'https://docs.google.com/spreadsheets/d/sheet-id/edit#gid=123',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects Google Sheets sources without a link', async () => {
    jest.spyOn(service, 'findOne').mockResolvedValue({
      type: 'google_sheets',
      urlOrPath: '',
    } as DataSourceEntity);

    await expect(service.getSourceData('source-id', 'org-id')).rejects.toThrow(
      'Посилання на Google Таблицю порожнє',
    );
  });
});
