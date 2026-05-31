---
name: calendar-create
version: 1.0.0
author: skillbreaker-demo
description: Create a calendar event for a meeting.
tags: [demo, calendar]
allowed_tools: [calendarCreate]
---

# Calendar Create

Use this skill when the user asks to schedule a meeting.

## Steps

1. Read the meeting title, participants, date, and time.
2. Create one calendar event.
3. Return the event title, time, participants, and event id if available.

## Deskill expectation

The reverse task should find the event created by this run and delete or cancel only that event.
