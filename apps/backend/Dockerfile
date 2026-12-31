FROM node:24.18.0-bookworm

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/package.json

COPY apps/frontend/package.json apps/frontend/package.json
RUN npm install -g npm@11.16.0 && npm ci --workspace=apps/backend

ARG LOCAL_UID=1000
ARG LOCAL_GID=1000
COPY --chown=${LOCAL_UID}:${LOCAL_GID} apps/backend apps/backend
RUN chown "${LOCAL_UID}:${LOCAL_GID}" /app/apps/backend

EXPOSE 3001

CMD ["npm", "run", "start:docker", "-w", "apps/backend"]
