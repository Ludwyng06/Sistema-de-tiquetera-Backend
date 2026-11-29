const { Client } = require('pg');

// Configuración de conexión a la base de datos
const client = new Client({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
});

async function showUsers() {
  try {
    // Conectar a la base de datos
    await client.connect();

    // Ejecutar consulta
    const result = await client.query(
      'SELECT id, nombre, usuario, rol, activo FROM users',
    );

    // Mostrar resultados
    console.log('Usuarios encontrados:', result.rowCount);
    console.table(result.rows);
  } catch (error) {
    console.error('Error al consultar usuarios:', error.message);
  } finally {
    // Cerrar la conexión
    await client.end();
  }
}

// Ejecutar la función
showUsers();
