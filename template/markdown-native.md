---
marp: true
theme: lab
paginate: true
---

## 収集と分析を分ける

<!-- columns: 3:2 -->
<!-- align: center middle -->

```d2
vars: {d2-config: {pad: 12}}
direction: down
input: Survey
check: Review
result: Analysis
input -> check -> result
```

<!-- caption -->
回答を確認してから集計する流れ

<!-- column -->

### 収集

日ごとに回答を記録する．

### 分析

確認が済んだ回答だけを集計する．

<!-- /columns -->

---

## 回答数は日ごとに異なる

```vega-lite
{
  "data": {"values": [
    {"日": "月", "件数": 8},
    {"日": "火", "件数": 15},
    {"日": "水", "件数": 12}
  ]},
  "mark": "bar",
  "encoding": {
    "x": {"field": "日", "type": "ordinal", "sort": null, "axis": {"labelAngle": 0, "title": null}},
    "y": {"field": "件数", "type": "quantitative"}
  }
}
```

<!-- caption -->
曜日別の回答数（説明用の架空データ）

---

## 集計する前に回答を確認する

<!-- caption -->
集計対象の判断基準

| 状態 | 扱い |
| --- | --- |
| 確認済み | 集計に含める |
| 未確認 | 確認が終わるまで保留する |

<!-- text: center -->

判断が難しい場合は理由を記録する．

<!-- /text -->
