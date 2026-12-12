# syntax=docker/dockerfile:1
# Etapas: base → build (compila) → tools (migraciones y seed en producción) → runtime (la imagen del API).
# runtime va al final porque es la que se construye por defecto (docker build sin --target)
FROM node:24-alpine AS base
WORKDIR /app
# CA de Amazon RDS: RDS exige SSL y pg verifica el certificado del servidor.
# Sin esto, pg y Prisma fallan con "self-signed certificate in certificate chain"
# (en una carpeta que ya existe: --chmod también se aplicaría a una carpeta nueva y el usuario node no podría entrar)
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/rds-global-bundle.pem

FROM base AS build
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Tareas de ECS de una sola ejecución contra RDS. Por defecto `npm run db:release`: crea o actualiza el usuario del API
# y su base (prisma/bootstrap-db.ts, con el usuario maestro) y aplica las migraciones. El seed (npm run seed) se lanza
# a mano. Conserva las devDependencies (la CLI de prisma y tsx), que la imagen del API no trae
FROM build AS tools
ENV NODE_ENV=production
COPY seed ./seed
USER node
CMD ["npm", "run", "db:release"]

FROM base AS runtime
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY views ./views
COPY public ./public

USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
