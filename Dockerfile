FROM python:3.13-slim
WORKDIR /app
COPY server.py ./
COPY public ./public
ENV BOGUS_CHESS_HOST=0.0.0.0
ENV BOGUS_CHESS_PORT=8080
EXPOSE 8080
CMD ["sh", "-c", "BOGUS_CHESS_PORT=${PORT:-8080} python server.py"]
