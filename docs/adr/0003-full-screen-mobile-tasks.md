# 0003. Open mobile tasks full screen

This decision was accepted on 2026-12-21. It supersedes the form sheet guidance in
[ADR 0002](0002-heroui-native-content-components.md). The component library remains unchanged.

## Context

On an iPhone the keyboard left little space for a partially expanded editor. Adding a
recipe could also require dismissing one sheet before iOS would present the next one.
The owner asked for tasks to occupy the screen.

## Decision

Use native tabs for the main destinations and push the import and editing routes on
the root stack. Keep short edits such as portions and times inline. A task that needs
the parent screen's live state, such as a unit picker or a cooking checklist, can use
a full-screen modal. Keep its header and primary action visible as the body scrolls.
The platform still presents its own photo picker, permissions, alerts and share UI.

## Consequences

Back navigation must protect unsaved input. Closing the filters discards pending
changes. Switching editor sections preserves the entire recipe, including unfinished
ingredient entries. In cooking mode, horizontal gestures change steps and vertical
gestures scroll the current instruction.
