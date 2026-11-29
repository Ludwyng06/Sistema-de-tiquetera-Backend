#!/bin/bash

# Rutas independientes del directorio de ejecución.
BACKEND_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FRONTEND_ROOT="${FRONTEND_ROOT:-$BACKEND_ROOT/../tiquetera-app}"
cd "$BACKEND_ROOT" || exit 1

# Colores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo "🔒 Iniciando verificación de seguridad..."

# Verificar dependencias
echo -e "\n${YELLOW}Verificando dependencias vulnerables...${NC}"
if [ -d "$FRONTEND_ROOT" ]; then
    (cd "$FRONTEND_ROOT" && npm audit)
fi
npm audit

# Verificar configuración SSL
echo -e "\n${YELLOW}Verificando configuración SSL...${NC}"
if [ -f /etc/nginx/sites-enabled/tiquetera-app.conf ]; then
    echo -e "${GREEN}✓ Configuración SSL encontrada${NC}"
    # Verificar redirección HTTPS
    if grep -q "return 301 https://" /etc/nginx/sites-enabled/tiquetera-app.conf; then
        echo -e "${GREEN}✓ Redirección HTTPS configurada${NC}"
    else
        echo -e "${RED}✗ Redirección HTTPS no configurada${NC}"
    fi
else
    echo -e "${RED}✗ Configuración SSL no encontrada${NC}"
fi

# Verificar variables de entorno
echo -e "\n${YELLOW}Verificando variables de entorno...${NC}"
if [ -f .env ]; then
    # Verificar JWT_SECRET
    if grep -q "JWT_SECRET=" .env && ! grep -q "JWT_SECRET=your_secure_jwt_secret_key" .env; then
        echo -e "${GREEN}✓ JWT_SECRET configurado${NC}"
    else
        echo -e "${RED}✗ JWT_SECRET no configurado o usando valor por defecto${NC}"
    fi
    
    # Verificar VAPID keys
    if grep -q "VAPID_PRIVATE_KEY=" .env && ! grep -q "VAPID_PRIVATE_KEY=your_secure_vapid_private_key" .env; then
        echo -e "${GREEN}✓ VAPID keys configuradas${NC}"
    else
        echo -e "${RED}✗ VAPID keys no configuradas o usando valores por defecto${NC}"
    fi
else
    echo -e "${RED}✗ Archivo .env no encontrado${NC}"
fi

# Verificar permisos de archivos
echo -e "\n${YELLOW}Verificando permisos de archivos...${NC}"
if [ -f .env ]; then
    if [ "$(stat -c %a .env)" = "600" ]; then
        echo -e "${GREEN}✓ Permisos correctos en .env${NC}"
    else
        echo -e "${RED}✗ Permisos incorrectos en .env${NC}"
    fi
fi

# Verificar configuración de CORS
echo -e "\n${YELLOW}Verificando configuración CORS...${NC}"
if grep -q "CORS_ORIGINS=" .env; then
    echo -e "${GREEN}✓ CORS configurado${NC}"
else
    echo -e "${RED}✗ CORS no configurado${NC}"
fi

# Verificar rate limiting
echo -e "\n${YELLOW}Verificando rate limiting...${NC}"
if grep -q "RATE_LIMIT" .env; then
    echo -e "${GREEN}✓ Rate limiting configurado${NC}"
else
    echo -e "${RED}✗ Rate limiting no configurado${NC}"
fi

# Verificar logs
echo -e "\n${YELLOW}Verificando configuración de logs...${NC}"
if [ -d /var/log/tiquetera ]; then
    echo -e "${GREEN}✓ Directorio de logs existe${NC}"
    # Verificar permisos del directorio de logs
    if [ "$(stat -c %a /var/log/tiquetera)" = "755" ]; then
        echo -e "${GREEN}✓ Permisos correctos en directorio de logs${NC}"
    else
        echo -e "${RED}✗ Permisos incorrectos en directorio de logs${NC}"
    fi
else
    echo -e "${RED}✗ Directorio de logs no encontrado${NC}"
fi

# Verificar backups
echo -e "\n${YELLOW}Verificando backups...${NC}"
if [ -d /var/backups/tiquetera ]; then
    echo -e "${GREEN}✓ Directorio de backups existe${NC}"
    # Verificar backup reciente (últimas 24 horas)
    if find /var/backups/tiquetera -name "backup_*.sql.gz" -mtime -1 | grep -q .; then
        echo -e "${GREEN}✓ Backup reciente encontrado${NC}"
    else
        echo -e "${RED}✗ No se encontró backup reciente${NC}"
    fi
else
    echo -e "${RED}✗ Directorio de backups no encontrado${NC}"
fi

echo -e "\n${YELLOW}Verificación de seguridad completada.${NC}" 
