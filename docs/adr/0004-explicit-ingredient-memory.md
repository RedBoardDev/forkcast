# 0004. Separate recipe corrections from personal ingredient names

Implemented on 2026-12-27. This revises the catalog write policy in D16.

## Context

A substitution can make sense for one meal. Reusing the substitution in future
imports can link different foods, merge their shopping quantities or suggest the
wrong product. An imported recipe can also contain a misspelling or an alternative.

## Decision

A recipe edit changes that line. A second explicit action in the ingredient
picker saves a spelling or creates a personal food. The confirmation identifies
the original name and the target. This action writes immediately to the paired
instance and survives cancellation of the recipe edit.

The server checks ownership in a transaction. The first unambiguous owner wins.
Conflicting or ambiguous spellings require a different name. The catalog accepts
a confirmed personal food as active. Its origin stays visible to the search
indexer, which treats its dietary classification as unverified.

## Consequences

The list and future imports can use a confirmed spelling without a cleanup queue.
An unmatched import remains usable as text. Renaming, merging and deleting
personal entries are separate catalog maintenance tasks. The catalog leaves
saved recipe ids intact. A reader can [refine an automatic parent link](../features/ingredients.md#reading-saved-recipes)
to a unique direct variant. Manual decisions stay authoritative.
