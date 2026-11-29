-- Ejecutar con psql y variables -v test_cedula=... -v test_username=...
-- -v test_pin=... -v test_password_hash=... (hash bcrypt generado localmente).
-- No guardar credenciales reales en este archivo.
INSERT INTO users (id, nombre, cedula, usuario, pin, contrasena, rol, activo, created_at, updated_at)
VALUES (
  uuid_generate_v4(), -- Generar un UUID v4 aleatorio
  'Cliente Test',
  :'test_cedula',
  :'test_username',
  :'test_pin',
  :'test_password_hash',
  'cliente', -- Rol
  true, -- Activo
  NOW(), -- created_at
  NOW() -- updated_at
); 
