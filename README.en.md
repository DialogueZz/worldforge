# WorldForge

[简体中文](README.md) · English

WorldForge is an offline desktop app for worldbuilding and long-form writing. Organize characters, places, and events in one world, connect them with maps, timelines, and relationship trees, then switch to the writing workspace to turn storylines and chapters into a manuscript.

## Features

| Feature | What you can do |
| --- | --- |
| Worldbuilding workspace | Keep material for multiple worlds in separate projects. Organize cards and illustrated notes with folders, document tabs, and search. |
| Content cards | Add aliases, covers, and properties to entries for characters, places, and more. Reference other documents and embed text, media, tables, radar charts, dialogue lists, and a 3D model viewer. Hide module titles and resize modules by dragging their edges. |
| Maps and diagrams | Start with built-in terrain or import a base map, then add markers linked to entries. Sketch ideas on a freeform canvas, connect events on timelines, and track characters in relationship trees. |
| Story outline | Arrange plot beats by storyline and chapter, group chapters into acts, and view dated plot beats on the storyline map. |
| Writing | Draft and organize rich-text manuscripts, consult worldbuilding cards alongside the editor, and use full-text search, version restore, writing goals, a timer, and focus mode. Import TXT files and export a single article or an entire manuscript as TXT. |
| Local backups | Export an entire world as JSON, including worldbuilding notes, manuscripts, maps, and images. Restoring a full backup from the home screen creates a new world. |

## Quick start

Run the following commands from the project root. **Node.js 22.12 or later** is required. The first dependency install downloads Electron.

```bash
npm install
npm start
```

Create and open a world on the home screen. Use the document tree on the left to create a card, map, or note. Click **进入写作** (Enter Writing) in the toolbar to open the world's manuscript, then **大纲** (Outline) to organize chapters and storylines. While drafting, use the reference pane on the right to look up worldbuilding material linked to the chapter.

## Local data and backups

WorldForge uses a local SQLite database. When running from source, it stores data in `cache/worldforge.db` under the project root. The installed app uses `cache/worldforge.db` next to the executable. Imported local map images are stored in `cache/maps/`.

Select a world on the home screen and choose **导出世界备份** (Export World Backup) to save `save.json`. Use **恢复世界备份** (Restore World Backup) to open an existing backup. Backups can contain complete manuscripts and imported images. Keep them separate from the public source repository.

## Development and builds

```bash
npm run dev    # Start the development environment with hot reload
npm run build  # Build the renderer and Electron main process
npm run dist   # Create a Windows installer in release/
```

The desktop app runs on Electron with a React, TypeScript, Vite, and Tailwind CSS interface. The `electron/` directory contains local storage and file operations. The `src/` directory contains the UI and editors. See [AGENTS.md](AGENTS.md) for project conventions in Chinese.

The feature design draws inspiration from vvd.world.
