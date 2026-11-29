import { MesasService } from './mesas.service';

describe('MesasService internal order projection', () => {
  it('loads only the selected table through internal authentication', async () => {
    const mesa = { id: 'mesa-1', meseroId: null };
    const orders = [{ id: 'order-1', mesaId: 'mesa-1' }];
    const http = { request: jest.fn(async () => orders) };
    const repository = { findOne: jest.fn(async () => ({ ...mesa })) };
    const service = new MesasService(
      http as never,
      repository as never,
      {} as never,
    );
    const result = await service.findOne('mesa-1');
    expect(http.request).toHaveBeenCalledWith(
      `${process.env.ORDENES_URL || 'http://ordenes:3000'}/api/internal/ordenes?mesaId=mesa-1`,
      { internal: true },
    );
    expect(result.ordenes).toEqual(orders);
    expect(result.mesero).toBeNull();
  });
});
