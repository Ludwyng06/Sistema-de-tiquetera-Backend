import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { ConfigPreciosComidas } from './config-precios-comidas.entity';
import { ConfigPreciosComidasService } from './config-precios-comidas.service';

describe('ConfigPreciosComidasService', () => {
  const initial = {
    precio_completo: 10000,
    porcentaje_bandeja: 60,
    porcentaje_sopa: 40,
  };
  let repo: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let service: ConfigPreciosComidasService;

  beforeEach(() => {
    repo = {
      findOne: jest.fn(),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 1, ...value })),
    };
    service = new ConfigPreciosComidasService(
      repo as unknown as Repository<ConfigPreciosComidas>,
    );
  });

  it('preserves 404 when no configuration exists', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.getConfigActual()).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('creates the initial configuration when PUT has no existing record', async () => {
    repo.findOne.mockResolvedValue(null);

    await expect(service.updateConfig(initial)).resolves.toEqual({
      id: 1,
      ...initial,
    });
    expect(repo.create).toHaveBeenCalledWith(initial);
    expect(repo.save).toHaveBeenCalledTimes(1);
  });

  it('updates an existing record without replacing omitted prices', async () => {
    repo.findOne.mockResolvedValue({ id: 7, ...initial });

    await expect(
      service.updateConfig({ precio_completo: 12000 }),
    ).resolves.toEqual({
      id: 7,
      ...initial,
      precio_completo: 12000,
      actualizado_en: expect.any(Date),
    });
    expect(repo.create).not.toHaveBeenCalled();
  });
});
