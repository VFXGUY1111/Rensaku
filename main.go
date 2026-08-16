package main

import (
	"context"
	"embed"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := NewApp()
	err := wails.Run(&options.App{
		Title: "AniLoom", Width: 1280, Height: 780, MinWidth: 980, MinHeight: 620,
		Frameless: true, StartHidden: true, BackgroundColour: &options.RGBA{R: 15, G: 15, B: 15, A: 1},
		AssetServer: &assetserver.Options{Assets: assets},
		OnStartup:   func(ctx context.Context) { app.Startup(ctx) },
		OnShutdown:  app.Shutdown,
		OnDomReady:  app.DomReady,
		DragAndDrop: &options.DragAndDrop{
			EnableFileDrop:  true,
			CSSDropProperty: "--wails-drop-target",
			CSSDropValue:    "drop",
		},
		Bind:    []interface{}{app},
		Windows: &windows.Options{WebviewIsTransparent: false, WindowIsTranslucent: false, DisableWindowIcon: true},
	})
	if err != nil {
		println(err.Error())
	}
}
