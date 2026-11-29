import { Test, TestingModule } from '@nestjs/testing';
import { ComidasController } from './comidas.controller';
import { ComidasService } from './comidas.service';

describe('ComidasController', () => {
  let controller: ComidasController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ComidasController],
      providers: [
        {
          provide: ComidasService,
          useValue: {
            findAll: jest.fn(),
            findOne: jest.fn(),
            findAllTipos: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            remove: jest.fn(),
            createTipo: jest.fn(),
            findTipo: jest.fn(),
            updateTipo: jest.fn(),
            removeTipo: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<ComidasController>(ComidasController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
