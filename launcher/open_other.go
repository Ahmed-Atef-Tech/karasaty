//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/exec"
)

// Non-Windows builds exist for testing; they just print / try xdg-open.
func openWindow(url string) {
	fmt.Println("open:", url)
	if os.Getenv("KARASATY_NO_OPEN") == "" {
		_ = exec.Command("xdg-open", url).Start()
	}
}

func showError(title, msg string) { fmt.Fprintln(os.Stderr, title+": "+msg) }
