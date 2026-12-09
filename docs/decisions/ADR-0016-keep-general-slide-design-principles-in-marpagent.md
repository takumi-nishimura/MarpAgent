---
id: ADR-0016
title: "Keep general slide design principles in MarpAgent"
type: decision
status: accepted
date: "2026-12-09"
authors:
  - devin
scope:
  - slide authoring and review skills
tags:
  - slide-design
  - agent-skills
depends_on: []
supersedes: []
issues: []
artifacts:
  revisions: []
  manifests: []
  results: []
  commands: []
---

# Keep general slide design principles in MarpAgent

## Context and Problem Statement

スライド設計の知識には，広く共有できる一般原則，個人または組織の偏好，MarpAgent固有の実装方法，validatorによる機械的検証が混在している．これらを1つの preference skill や layout reference に混ぜると，個人の既定が普遍的原則に見えたり，実装技能が個人の好みを上書きしたりする．

## Decision Drivers

* MarpAgentを別のユーザー環境でも使える一般 baseline にする．
* 個人・組織・用途別の偏好は，MarpAgentとは別の style guidance として上書きできるようにする．
* layout mechanism，component behavior，validator rulesと設計判断を区別する．
* 科学的な図の意味を，見た目の統一ルールで壊さない．

## Considered Options

### Option 1：Keep design guidance in a personal preference skill

* 利点：個人環境では一貫した見た目を出しやすい．
* 欠点：MarpAgentだけを使う環境では一般原則を参照できず，個人の好みと一般原則の区別が残らない．

### Option 2：Keep all general guidance inside implementation-oriented skills

* 利点：新しい参照先を増やさずに済む．
* 欠点：layout mechanismやcomponent使用法と設計判断が混ざり，authoring・reviewの両方から参照しにくい．

### Option 3：Keep general principles in MarpAgent and preferences outside it

* 利点：一般 baseline，個人の好み，実装，検証の責務を分けられる．
* 欠点：参照先が1つ増え，authoring skillからの案内を保守する必要がある．

## Decision Outcome

### Chosen Option

Option 3を採用する．MarpAgentに内部参照スキル`marp-design-principles`を持ち，聴衆とストーリー，視覚構成，データ可視化と科学的な図の適応，アクセシビリティ，rendered visual QAの一般原則を置く．`slide-author`と`slide-review`はこの参照を設計判断の baseline とし，`marp-slide-types`はそれを具体的なMarpAgent layoutへ変換する役割を持つ．

### Scope

MarpAgentによるスライド作成とレビューを対象とする．明示された依頼やdeck briefを最優先し，ユーザー・組織・会場別の style guidance が供給されている場合は一般原則より先に適用する．

### Non-goals

個人の偏好そのものをMarpAgentへ移さない．validatorの機械的ルールや theme implementation を変更しない．PowerPointやKeynote固有の実装方法を定めない．

## Consequences

### Positive

* MarpAgent単体でも，個人の好みに依存しない設計判断の baseline を参照できる．
* preference layerは「何を既定として強めるか」に集中できる．
* 科学的な図のencodingとプレゼン用の可読性適応を区別できる．

### Negative

* 参照スキル間のリンクを更新し忘れると，古い設計判断が残る可能性がある．

### Neutral

* 一般原則は固定的なテンプレートではなく，briefとrendered resultに照らして判断する材料として扱う．

## Validation

* `uv run .github/records.py validate`：86件のrecordを検証
* `npm run test:ci`：59件中59件pass
* `git diff --check`：問題なし

## Related Records

なし．
