import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PedidosService } from './pedidos.service';
import { Pedido } from './entities/pedido.entity';
import { NotFoundException } from '@nestjs/common';

describe('PedidosService', () => {
  let service: PedidosService;
  let pedidoRepository: Repository<Pedido>;

  const mockPedido = {
    id: '1',
    ordenId: '1',
    clienteId: '1',
    metodoPago: 'efectivo' as const,
    total: 100,
    productos: [],
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PedidosService,
        {
          provide: getRepositoryToken(Pedido),
          useValue: {
            create: jest.fn().mockReturnValue(mockPedido),
            save: jest.fn().mockResolvedValue(mockPedido),
            find: jest.fn().mockResolvedValue([mockPedido]),
            findOne: jest.fn().mockResolvedValue(mockPedido),
            merge: jest.fn(),
            remove: jest.fn().mockResolvedValue(mockPedido),
          },
        },
      ],
    }).compile();

    service = module.get<PedidosService>(PedidosService);
    pedidoRepository = module.get<Repository<Pedido>>(
      getRepositoryToken(Pedido),
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a new pedido', async () => {
      const createPedidoDto = {
        ordenId: '1',
        clienteId: '1',
        metodoPago: 'efectivo' as const,
        total: 100,
        productos: [],
      };

      const result = await service.create(createPedidoDto);
      expect(result).toEqual(mockPedido);
      expect(pedidoRepository.create).toHaveBeenCalledWith({
        orden_id: createPedidoDto.ordenId,
        cliente_id: createPedidoDto.clienteId,
        metodo_pago: createPedidoDto.metodoPago,
        total: createPedidoDto.total,
        observaciones: undefined,
      });
      expect(pedidoRepository.save).toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    it('should return an array of pedidos', async () => {
      const result = await service.findAll();
      expect(result).toEqual([mockPedido]);
      expect(pedidoRepository.find).toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    it('should return a pedido by id', async () => {
      const result = await service.findOne('1');
      expect(result).toEqual(mockPedido);
      expect(pedidoRepository.findOne).toHaveBeenCalled();
    });

    it('should throw NotFoundException if pedido not found', async () => {
      jest.spyOn(pedidoRepository, 'findOne').mockResolvedValue(null);
      await expect(service.findOne('999')).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('should update a pedido', async () => {
      const updatePedidoDto = {
        total: 150,
      };

      const result = await service.update('1', updatePedidoDto);
      expect(result).toEqual(mockPedido);
      expect(pedidoRepository.merge).toHaveBeenCalled();
      expect(pedidoRepository.save).toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should remove a pedido', async () => {
      const result = await service.remove('1');
      expect(result).toEqual(mockPedido);
      expect(pedidoRepository.remove).toHaveBeenCalled();
    });
  });
});
