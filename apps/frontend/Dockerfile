FROM node:24.18.0-bookworm

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/frontend/package.json apps/frontend/package.json

COPY apps/backend/package.json apps/backend/package.json
RUN npm install -g npm@11.16.0 && npm ci --workspace=apps/frontend

ARG LOCAL_UID=1000
ARG LOCAL_GID=1000
COPY --chown=${LOCAL_UID}:${LOCAL_GID} apps/frontend apps/frontend
RUN chown "${LOCAL_UID}:${LOCAL_GID}" /app/apps/frontend

EXPOSE 3000

CMD ["sh", "-lc", "cd /app && mkdir -p apps/frontend/.next/dev && rm -f apps/frontend/.next/dev/lock && npm run dev -w apps/frontend -- --webpack --hostname 0.0.0.0 --port 3000"]
