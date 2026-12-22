# syntax=docker/dockerfile:1
FROM golang:1.22-alpine AS builder

WORKDIR /app
RUN apk add --no-cache git ca-certificates tzdata

COPY go.mod go.sum* ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -o /app/bin/server ./cmd/server

# Optional goose binary for independent migrate container
RUN go install github.com/pressly/goose/v3/cmd/goose@v3.21.1

FROM alpine:3.20

RUN apk add --no-cache ca-certificates tzdata curl \
  && addgroup -S app && adduser -S -G app app

WORKDIR /app
COPY --from=builder /app/bin/server /app/server
COPY --from=builder /go/bin/goose /usr/local/bin/goose
COPY --from=builder /app/migrations /app/migrations

RUN chown -R app:app /app
USER app

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/healthz || exit 1

CMD ["/app/server"]
