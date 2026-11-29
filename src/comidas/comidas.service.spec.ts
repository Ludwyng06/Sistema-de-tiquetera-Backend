import { Test, TestingModule } from '@nestjs/testing';
import { ComidasService } from './comidas.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Comida } from './entities/comida.entity';
import { TipoComida } from './entities/tipo-comida.entity';

describe('ComidasService', () => {
  let service: ComidasService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ComidasService,
        {
          provide: getRepositoryToken(Comida),
          useValue: {
            find: jest.fn(),
            findOne: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: getRepositoryToken(TipoComida),
          useValue: {
            find: jest.fn(),
            findOne: jest.fn(),
            create: jest.fn(),
            save: jest.fn(),
            delete: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ComidasService>(ComidasService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
