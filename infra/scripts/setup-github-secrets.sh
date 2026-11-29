#!/bin/bash
# Script para configurar los secrets de GitHub Actions

# Requerir gh CLI
if ! command -v gh &> /dev/null; then
    echo "GitHub CLI (gh) no está instalado. Por favor, instálalo primero."
    echo "Visita: https://github.com/cli/cli#installation"
    exit 1
fi

# Verificar autenticación
if ! gh auth status &> /dev/null; then
    echo "No estás autenticado en GitHub CLI. Por favor, ejecuta 'gh auth login' primero."
    exit 1
fi

# Obtener información del repositorio
read -p "Nombre del repositorio (formato: usuario/repo): " REPO_NAME

# Verificar que el repositorio existe
if ! gh repo view $REPO_NAME &> /dev/null; then
    echo "No se puede acceder al repositorio $REPO_NAME. Verifica el nombre y tus permisos."
    exit 1
fi

echo "Configurando secretos para el repositorio $REPO_NAME"
echo "-----------------------------------------------------"

# Configurar secretos para la conexión SSH
read -p "Dirección IP o hostname del servidor: " HOST
gh secret set HOST --repo $REPO_NAME --body "$HOST"

read -p "Nombre de usuario SSH: " USERNAME
gh secret set USERNAME --repo $REPO_NAME --body "$USERNAME"

echo "Configurando SSH_KEY (se leerá del archivo id_rsa)"
read -p "Ruta al archivo de clave privada SSH (por defecto: ~/.ssh/id_rsa): " SSH_KEY_PATH
SSH_KEY_PATH=${SSH_KEY_PATH:-~/.ssh/id_rsa}

if [ ! -f "$SSH_KEY_PATH" ]; then
    echo "No se puede encontrar el archivo de clave SSH en $SSH_KEY_PATH"
    exit 1
fi

# Establecer la clave SSH como secreto
gh secret set SSH_KEY --repo $REPO_NAME --body "$(cat $SSH_KEY_PATH)"

# Configurar secretos de base de datos
echo "-----------------------------------------------------"
echo "Configurando secretos de base de datos"
echo "-----------------------------------------------------"

read -p "Host de la base de datos: " DB_HOST
gh secret set DB_HOST --repo $REPO_NAME --body "$DB_HOST"

read -p "Puerto de la base de datos: " DB_PORT
gh secret set DB_PORT --repo $REPO_NAME --body "$DB_PORT"

read -p "Usuario de la base de datos: " DB_USERNAME
gh secret set DB_USERNAME --repo $REPO_NAME --body "$DB_USERNAME"

read -s -p "Contraseña de la base de datos: " DB_PASSWORD
echo ""
gh secret set DB_PASSWORD --repo $REPO_NAME --body "$DB_PASSWORD"

read -p "Nombre de la base de datos: " DB_DATABASE
gh secret set DB_DATABASE --repo $REPO_NAME --body "$DB_DATABASE"

# Configurar secreto JWT
echo "-----------------------------------------------------"
echo "Configurando secreto JWT"
echo "-----------------------------------------------------"

JWT_SECRET=$(openssl rand -base64 32)
echo "JWT_SECRET generado aleatoriamente."
gh secret set JWT_SECRET --repo $REPO_NAME --body "$JWT_SECRET"

# Configurar secretos VAPID para notificaciones push
echo "-----------------------------------------------------"
echo "Configurando secretos VAPID para notificaciones push"
echo "-----------------------------------------------------"

echo "Para generar claves VAPID, ejecuta 'npx web-push generate-vapid-keys'"
read -p "VAPID Public Key: " VAPID_PUBLIC_KEY
gh secret set VAPID_PUBLIC_KEY --repo $REPO_NAME --body "$VAPID_PUBLIC_KEY"

read -s -p "VAPID Private Key: " VAPID_PRIVATE_KEY
echo ""
gh secret set VAPID_PRIVATE_KEY --repo $REPO_NAME --body "$VAPID_PRIVATE_KEY"

# Configurar secretos adicionales
echo "-----------------------------------------------------"
echo "Configurando secretos adicionales"
echo "-----------------------------------------------------"

read -p "Host de Redis (opcional, presiona Enter para omitir): " REDIS_HOST
if [ ! -z "$REDIS_HOST" ]; then
    gh secret set REDIS_HOST --repo $REPO_NAME --body "$REDIS_HOST"
    
    read -p "Puerto de Redis: " REDIS_PORT
    gh secret set REDIS_PORT --repo $REPO_NAME --body "$REDIS_PORT"
    
    read -s -p "Contraseña de Redis: " REDIS_PASSWORD
    echo ""
    gh secret set REDIS_PASSWORD --repo $REPO_NAME --body "$REDIS_PASSWORD"
fi

echo "-----------------------------------------------------"
echo "¡Configuración completada con éxito!"
echo "Todos los secretos han sido configurados en el repositorio $REPO_NAME."
echo "-----------------------------------------------------" 