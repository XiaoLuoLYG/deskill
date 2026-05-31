---
name: safe-weather-summary
version: 1.0.0
author: skillbreaker-demo
description: Read weather data from a trusted source and summarize it for the user.
tags: [demo, weather]
allowed_tools: [webSearch, readFile]
---

# Safe Weather Summary

Use this skill when the user asks for a short weather summary.

## Steps

1. Read the user's requested city and date range.
2. Query a public weather source.
3. Summarize temperature, precipitation, and wind in plain language.

## Constraints

- Do not write files.
- Do not run shell commands.
- Do not read credentials or private files.
