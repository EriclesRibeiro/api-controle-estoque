#!/bin/sh
set -eu

# Aplica migrations pendentes antes de iniciar a API (LLD seção 12).
./node_modules/.bin/prisma migrate deploy

exec node dist/main.js
