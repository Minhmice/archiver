# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Designers on a small design team collecting visual references while doom-scrolling Pinterest, Behance, Dribbble, clipboard and local files, then copying chosen images into Figma.
- Team lead who reviews the board and is the only one who approves deletions.
- Task-giver who briefs a campaign.
- Clients who open a project share link: they see everything, can heart/vote and add images, never edit or delete.

## Product Purpose

Archiver is a shared, campaign-scoped moodboard. It shortens the gap between seeing a reference and placing it in Figma while keeping source, context, cache, canvas position and team decisions. Success: references are found again, reviewed together and handed to Figma fast; the board never becomes an unsearchable dump.

## Positioning

Self-hosted team moodboard with durable cached media, server-enforced roles, realtime review and a safe copy-to-Figma path. Figma is a paste destination only; Archiver does not manage Figma or edit pixels.

## Operating Context

- Runs on an old laptop that stays online; external access through Cloudflare Tunnel or equivalent HTTPS boundary.
- Browser extension (MV3) saves from the web with an offline outbox.
- Main surface: infinite canvas with pan/zoom, selection, inspector, activity, trash, share/invite dialogs.

## Capabilities and Constraints

- Campaign/project switcher, auth, invites, guest share links.
- Upload, paste, URL ingest (`normal` / `optimize`), dominant color palette, search by name/tag/color.
- Hearts/votes, deletion request → lead approval → trash/restore/purge, checkpoints, activity feed, realtime presence.
- Copy PNG to Figma via Clipboard API with safe conversion.
- Animation must never delay ingest or extension saves; canvas animation stays transform/opacity.

## Product Principles

1. Find it again beats collect more.
2. Figma is the destination, not the workspace.
3. Permissions live on the server; UI only reflects them.
4. Never lose a save: queue, retry, show state honestly.
5. Motion supports orientation and feedback, never blocks work.

## Accessibility & Inclusion

`prefers-reduced-motion` must remove nonessential motion. Keyboard focus visible on every control.
