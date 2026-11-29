const fetch = require('node-fetch');
const API_URL = process.env.DEV_API_URL || 'http://localhost:3000/api';
if (!process.env.DEV_USERNAME || !process.env.DEV_PASSWORD) {
  throw new Error(
    'Define DEV_USERNAME y DEV_PASSWORD antes de ejecutar este script',
  );
}

async function testAuth() {
  try {
    // Intento de inicio de sesión
    console.log('Intentando iniciar sesión...');
    const loginResponse = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username: process.env.DEV_USERNAME,
        password: process.env.DEV_PASSWORD,
      }),
    });

    const loginData = await loginResponse.json();

    if (loginResponse.status === 201) {
      console.log('Inicio de sesión exitoso!');

      // Consultar usuarios usando el token
      const usersResponse = await fetch(`${API_URL}/users`, {
        headers: {
          Authorization: `Bearer ${loginData.access_token}`,
        },
      });

      const usersData = await usersResponse.json();
      console.log('\nUsuarios encontrados:');
      console.table(usersData);
    } else {
      console.error(
        'Error al iniciar sesión:',
        loginData.message || 'Error desconocido',
      );
    }
  } catch (error) {
    console.error('Error en la solicitud:', error.message);
  }
}

// Ejecutar la prueba
testAuth();
