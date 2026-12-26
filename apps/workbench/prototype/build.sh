#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p dist
cp ../public/favicon.ico dist/studio.ico
../node_modules/.bin/esbuild app.jsx --bundle --jsx=automatic --minify --outfile=dist/app.js
cp index.html dist/
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
const read=name=>readFileSync('dist/'+name,'utf8')
writeFileSync('dist/workbench.html',read('index.html').replace('<link rel="stylesheet" href="./app.css" />',()=>'<style>'+read('app.css')+'</style>').replace('<script defer src="./app.js"></script>',()=>'<script>'+read('app.js').replaceAll('./studio.ico','data:image/x-icon;base64,'+readFileSync('dist/studio.ico').toString('base64')).replaceAll('</script','<\\/script')+'</script>'))
JS

# Standalone visual exploration. Keep the regular interaction prototype intact.
../node_modules/.bin/esbuild visual/study.jsx --bundle --jsx=automatic --minify --outfile=dist/study.js

node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs'
const inline=(file)=>readFileSync('dist/'+file,'utf8')
const code=inline('study.js').replaceAll('</script','<\\/script').replaceAll('./studio.ico','data:image/x-icon;base64,'+readFileSync('dist/studio.ico').toString('base64'))
writeFileSync('dist/visual.html',inline('index.html').replace('双主题原型','视觉走读').replace('<link rel="stylesheet" href="./app.css" />',()=>'<style>'+inline('study.css')+'</style>').replace('<script defer src="./app.js"></script>',()=>'<script>'+code+'</script>'))
JS
