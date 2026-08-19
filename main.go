package main

import (
	"context"
	"embed"
	"encoding/json"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed wails.json
var wailsJSON []byte

func main() {
	type wailsInfo struct {
		Info struct {
			ProductVersion string `json:"productVersion"`
		} `json:"info"`
	}
	version := "Unknown"
	var config wailsInfo
	if err := json.Unmarshal(wailsJSON, &config); err == nil && config.Info.ProductVersion != "" {
		version = config.Info.ProductVersion
	}
	app := NewApp(version)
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
