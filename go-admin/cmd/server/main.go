package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"go-admin/internal/config"
	"go-admin/internal/database"
	"go-admin/internal/router"
	"go-admin/internal/service"

	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
)

func main() {
	cfg, generatedSecret := config.Load()

	var log *zap.Logger
	var err error
	if cfg.GinMode == "debug" {
		log, err = zap.NewDevelopment()
	} else {
		log, err = zap.NewProduction()
	}
	if err != nil {
		panic(err)
	}
	defer func() { _ = log.Sync() }()

	if generatedSecret {
		log.Warn("JWT_SECRET is not set; generated an ephemeral secret for this process. Set JWT_SECRET in production.")
	}

	db, err := database.Connect(cfg, log)
	if err != nil {
		log.Fatal("failed to initialize database", zap.Error(err))
	}

	gin.SetMode(cfg.GinMode)
	engine := router.New(cfg, db)

	schedCtx, schedCancel := context.WithCancel(context.Background())
	defer schedCancel()
	service.NewJobService(db, service.NewConfigService(db)).StartScheduler(schedCtx)

	srv := &http.Server{
		Addr:              ":" + cfg.AppPort,
		Handler:           engine,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Info("go-admin server listening", zap.String("addr", srv.Addr), zap.String("mode", cfg.GinMode))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal("server failed", zap.Error(err))
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Info("shutting down go-admin server...")
	schedCancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Error("forced server shutdown", zap.Error(err))
	}
	log.Info("go-admin server exited")
}
