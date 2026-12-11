# ---- Build stage ----
FROM node:22-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY . .
ARG VITE_API_URL=http://localhost:8080
ARG VITE_CHATBOT_API_URL=
ARG VITE_ENABLE_SANDBOX_UI=false
ENV VITE_API_URL=$VITE_API_URL \
    VITE_CHATBOT_API_URL=$VITE_CHATBOT_API_URL \
    VITE_ENABLE_SANDBOX_UI=$VITE_ENABLE_SANDBOX_UI
RUN npm run build

# ---- Runtime stage (nginx) ----
FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
