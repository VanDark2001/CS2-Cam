package main

import (
	demoinfocs "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs"
	"io"
)

func newParser(stream io.Reader) demoinfocs.Parser { return demoinfocs.NewParser(stream) }
