# yolksplattr

- an audio sprite splitter built to extract audio as individual files from shell shockers


## requirements

- node.js 20 or newer, or bun (node.js is used to run the server)
- ffmpeg available on `PATH`
- you can optionally install `ffmpeg-static` and the splitter will use it automatically:

```sh
npm install ffmpeg-static
```

## running

```sh
npm start
```

or with bun:

```sh
bun start
```

the server starts at `http://127.0.0.1:4317` and opens it in your browser. to suppress automatic browser opening:

```sh
# windows powershell
$env:NO_OPEN="1"; npm start

# macos or linux
NO_OPEN=1 npm start
```

you can set a different port with the `PORT` environment variable, if you'd like

## usage

- the default manifest url points to shell shockers' [`sounds.json`](https://shellshock.io/sound/sounds.json)
- the source audio is resolved from the manifest's `resources` list (automatic mode tries webm, ogg, and mp3)
- remote source audio is cached in the output directory's `_source` folder
- output formats: mp3, ogg and wav
- the optional sound filter is a javascript regex pattern
- `manifest.json` is written in the `[path, soundName]` format used by the game's sound list
- you can also enter a local manifest path! its referenced audio resource is resolved relative to that manifest, unless a local source path is supplied in advanced settings

## notice

this app binds only to `127.0.0.1`, so it is not exposed to your local network. ffmpeg also runs asynchronously so the web interface can continue updating while sounds are extracted!

this project is an independent utility and is not affiliated with Shell Shockers, or Blue Wizard Digital Inc.
