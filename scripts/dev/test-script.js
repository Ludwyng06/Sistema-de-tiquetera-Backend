console.log('Iniciando script de prueba');

// Primero vamos a intentar crear una tiquetera manualmente en la base de datos
// Modifica el método create en tiqueteras.service.ts
// Simplificando para que solo cree la tiquetera sin el movimiento inicial

/*
Cambios necesarios en tiqueteras.service.ts:

async create(createTiqueteraDto: CreateTiqueteraDto): Promise<Tiquetera> {
  try {
    console.log('Iniciando creación de tiquetera:', createTiqueteraDto);
    
    // Verificar que exista el cliente
    const cliente = await this.userRepository.findOne({
      where: { id: createTiqueteraDto.cliente_id }
    });
    
    if (!cliente) {
      throw new NotFoundException(`Usuario con ID ${createTiqueteraDto.cliente_id} no encontrado`);
    }
    
    console.log('Cliente encontrado:', cliente);
    
    // Crear la tiquetera con los datos básicos
    const nuevaTiquetera = this.tiqueteraRepository.create({
      cliente_id: createTiqueteraDto.cliente_id,
      saldoInicial: createTiqueteraDto.saldoInicial,
      saldoDisponible: createTiqueteraDto.saldoInicial,
      total_asignado: createTiqueteraDto.saldoInicial,
      usados: 0,
      pendientes: 0,
      activo: true,
      estado: 'activa',
      fechaVencimiento: createTiqueteraDto.fechaVencimiento
    });
    
    // Asignar relación con cliente manualmente
    nuevaTiquetera.cliente = cliente;
    
    // Guardar la tiquetera en la base de datos
    const result = await this.tiqueteraRepository.save(nuevaTiquetera);
    console.log('Tiquetera guardada con éxito:', result);
    
    // Retornar la tiquetera guardada
    return result;
  } catch (error) {
    console.error('Error en la creación de tiquetera:', error);
    throw error;
  }
}
*/

// Después de modificar el método create, reinicia el servidor backend
// Luego abre Swagger en http://localhost:3000/api
// 1. Autentícate como admin con /auth/login
// 2. Usa el token JWT para hacer una petición de creación de tiquetera
// 3. Revisa los logs del servidor para ver qué está sucediendo

// Instrucciones para arreglar el problema:
// 1. Simplifica el método create eliminando el movimiento inicial
// 2. Si eso funciona, agrega manualmente el movimiento después
// 3. Asegúrate que tiquetera.cliente y tiquetera.cliente_id estén correctamente asignados
