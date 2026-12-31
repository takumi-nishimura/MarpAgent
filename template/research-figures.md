---
marp: true
theme: lab
plotStyle: whitegrid
plotPalette: deep
paginate: true
---

## 操作入力を記録し，条件ごとに誤差を求める

```d2
direction: right
vars: {d2-config: {pad: 20}}
manual: Manual
shared: Shared
manual -> Log
shared -> Log
Log -> Error
```

---

## 模擬データで2条件の推移を比較する

```vega-lite
{
  "width": 760,
  "height": 330,
  "data": {"values": [
    {"秒": 0, "誤差": 20, "条件": "A"},
    {"秒": 1, "誤差": 16, "条件": "A"},
    {"秒": 2, "誤差": 14, "条件": "A"},
    {"秒": 0, "誤差": 20, "条件": "B"},
    {"秒": 1, "誤差": 12, "条件": "B"},
    {"秒": 2, "誤差": 9, "条件": "B"}
  ]},
  "mark": {"type": "line", "point": true},
  "encoding": {
    "x": {"field": "秒", "type": "quantitative", "title": "時間（秒）", "axis": {"tickMinStep": 1}},
    "y": {"field": "誤差", "type": "quantitative", "title": "誤差（mm）"},
    "color": {"field": "条件", "type": "nominal"},
    "strokeDash": {"field": "条件", "type": "nominal"}
  }
}
```
