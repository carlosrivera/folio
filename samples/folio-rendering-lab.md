---
layout: report
theme: editorial
title: North Coast Station Commissioning
kicker: RENDERING LAB / FIELD SYSTEMS
client: North Coast Field Station
prepared-by: Station Operations Group
date: November 30, 2026
document-id: NC-LAB-26
toc: true
header-left: NORTH COAST STATION
footer-left: FOLIO RENDERING LAB
---

## Commissioning brief {#brief}

This fictional commissioning report follows an environmental sensor array from intake through validation, release, and handover. Its diagrams, data, and code are contained in this Markdown file. The photos are local assets from the North Coast sample.[^fixture]

![Pacific headland and coastal access trail](north-coast/headland.png "The bluff trail gives the crew access to the northern station.") {width=full}

| Station | Location | Handover gate | Owner |
| --- | --- | --- | --- |
| H1 | Upper trail | Clock drift under 2 s | Field systems |
| H2 | Bluff toe | Eight-hour battery reserve | Power |
| T1 | Pool shelf | Complete calibration record | Instrumentation |
| T2 | Outer shelf | Export verified from backup | Data quality |

> [!NOTE]
> Start at the [diagram sheets](#diagrams), then compare the [CSV charts](#charts) and [code continuation](#long-code). The [final checklist](#handover) gives each stress section a visible endpoint.

[^fixture]: All station IDs, telemetry, and commissioning results are synthetic. The two local photos were generated for the North Coast field report.

<!-- pagebreak -->

## Diagram sheets {#diagrams}

### Intake and release flowchart

The intake path rejects records with bad clocks. A quarantined record remains available for the next shift to review.

```mermaid width=full
flowchart TB
  A[Receive sample] --> B{Clock valid?}
  B -->|Yes| C[Normalize and release]
  B -->|No| D[Quarantine]
```

### Relay acknowledgement sequence

```mermaid
sequenceDiagram
    participant S as Station
    participant R as Relay
    participant A as Archive
    S->>R: Send sample batch
    R->>A: Store keyed batch
    alt checksum matches
        A-->>R: Stored
        R-->>S: Acknowledge
    else checksum differs
        A-->>R: Request retry
        R-->>S: Keep local copy
    end
```

### Station lifecycle

```mermaid
stateDiagram-v2
    [*] --> Provisioned
    Provisioned --> Calibrating
    Calibrating --> Recording: checks pass
    Recording --> Paused: battery low
    Paused --> Calibrating: power restored
    Recording --> Archived: run closed
    Archived --> [*]
```

### Registry relationships

```mermaid
erDiagram
    STATION ||--o{ SENSOR : hosts
    SENSOR ||--o{ READING : emits
    STATION ||--o{ INSPECTION : receives
    STATION {
        string station_id PK
        string name
    }
    SENSOR {
        string sensor_id PK
        string channel
    }
    READING {
        string reading_id PK
        float value
    }
    INSPECTION {
        string inspection_id PK
        date inspected_on
    }
```

### Allocation at handover

```mermaid
pie showData
    "Active stations" : 9
    "Spare units" : 3
    "Bench repair" : 2
```

<!-- landscape -->

### Landscape schedule

```mermaid width=full
gantt
    title Station commissioning window
    dateFormat YYYY-MM-DD
    axisFormat %b %d
    section Field
    Establish access route :done, a1, 2026-11-23, 2d
    Install stations       :done, a2, after a1, 2d
    Record test window     :active, a3, after a2, 3d
    section Archive
    Verify batch checksums :b1, after a2, 2d
    Review handover        :b2, after a3, 1d
```

The schedule uses a landscape sheet. The chart section resumes in portrait.

<!-- /landscape -->

## CSV charts {#charts}

### Counts and trends

```chart bar stacked title="Readings by station and shift" unit=" samples" values
Station,Day,Night
H1,42,29
H2,35,32
T1,51,38
T2,39,30
```

```csv chart=line title="Median relay delay" unit=ms target=80
Window,Primary,Backup
00:00,51,70
04:00,72,87
08:00,64,77
12:00,59,82
16:00,67,76
20:00,55,69
```

```chart area title="Battery reserve by window" unit=Wh
Window,H1,T2
00:00,120,95
04:00,110,83
08:00,98,81
12:00,112,93
16:00,121,102
20:00,117,99
```

### Distribution and correlation

```chart scatter title="Temperature versus relay delay"
Observation,X,Y
H1-1,12.2,51
H1-2,14.1,63
H2-1,13.2,57
H2-2,15.9,72
T1-1,11.2,47
T1-2,12.8,55
T2-1,10.8,44
T2-2,13.7,60
```

```chart heatmap title="Signal quality by hour and station"
Window,H1,H2,T1,T2
00:00,91,84,76,69
06:00,87,82,73,71
12:00,96,91,87,82
18:00,89,88,79,72
```

```chart histogram title="Distribution of sample age" unit=s
Age
4
9
12
15
15
19
22
22
23
27
27
28
31
31
34
38
42
```

### Composition and movement

```chart donut title="Record disposition"
Disposition,Records
Accepted,168
Repeated,21
Quarantined,11
```

```chart waterfall title="Inventory changes over the trial" unit=units
Activity,Change
Starting inventory,32
Installed,-13
Loaned,-4
Recovered,6
Repaired,2
```

```chart sankey title="Samples from intake to disposition"
Source,Target,Value
Upper trail,Day relay,45
Upper trail,Night relay,26
Pool shelf,Day relay,53
Pool shelf,Night relay,34
Day relay,Accepted,86
Day relay,Repeated,8
Day relay,Quarantined,4
Night relay,Accepted,49
Night relay,Repeated,7
Night relay,Quarantined,4
```

```chart candlestick title="Battery voltage range by day" unit=V
Day,Open,High,Low,Close
Mon,12.6,13.2,12.2,12.9
Tue,12.9,13.4,12.1,12.4
Wed,12.4,13.0,12.0,12.8
Thu,12.8,13.5,12.5,13.1
Fri,13.1,13.4,12.7,12.9
```

<!-- pagebreak -->

## Code, markup, and math {#languages}

These snippets use the same sample schema. The query flags old records, the parser reads a single JSON record, and the calibration example clamps a normalized value. The shell command uses only local files.

```sql title="readings.sql" numbers start=28 {4-5}
SELECT station_id, COUNT(*) AS stale_readings
FROM readings
WHERE run_id = 'trial-26'
  AND received_at - sampled_at > INTERVAL '120 seconds'
GROUP BY station_id
ORDER BY stale_readings DESC;
```

```python title="read_batch.py" numbers {4}
import json
from pathlib import Path

batch = json.loads(Path("batch.json").read_text(encoding="utf-8"))
accepted = [row for row in batch if row["quality"] == "accepted"]
print(f"{len(accepted)} samples accepted")
```

```rust title="calibration.rs" numbers
fn normalize(value: f64, blank: f64, span: f64) -> Option<f64> {
    if !value.is_finite() || !span.is_finite() || span <= 0.0 {
        return None;
    }
    Some(((value - blank) / span).clamp(0.0, 1.0))
}
```

```go title="latest.go" numbers
package samples

type Reading struct {
    Sequence int
    Value    float64
}

func latest(a, b Reading) Reading {
    if b.Sequence > a.Sequence {
        return b
    }
    return a
}
```

::: keep
```bash title="inspect.sh"
printf '%s\n' "Station trial-26"
wc -l ./readings.csv
head -n 4 ./readings.csv
```
:::

```yaml title="station.yml"
station: T2
window:
  interval_seconds: 15
  minimum_samples: 32
quality:
  allow_repeats: false
  stale_after_seconds: 120
```

```json title="sample.json"
{"station":"T2","sequence":41,"value":0.82,"quality":"accepted"}
```

```diff-ts title="Clock tolerance adjustment" numbers start=17
 const SAMPLE_INTERVAL_MS = 15_000;
-const MAX_CLOCK_DRIFT_MS = 5_000;
+const MAX_CLOCK_DRIFT_MS = 2_000;
 const MAX_RETRIES = 3;
```

The fractional acceptance rate is $p = n_{\mathrm{accepted}} / n_{\mathrm{received}}$. Where $0 < p < 1$, the scale of sampling variation is

$$
\sigma_{\hat{p}} = \sqrt{\frac{p(1-p)}{n}}.
\tag{1}
$$

<!-- pagebreak -->

## Numbered code continuation {#long-code}

The next fence starts at line **101** and has no manual page breaks inside it. Look for every line number through **240** and the final string `CODE-END-240`. Line **109** holds a single string long enough to wrap across sheets. Its last segment ends in `TOKEN-END`.

```typescript title="acceptance-plan.ts" numbers start=101 {17,40,78,112,140}
type Gate = {
  id: string;
  channel: "clock" | "power" | "quality" | "relay";
  minimum: number;
  maximum: number;
};

// One token wider than a printed column.
const trace = "TRACE001ABCD0123456789_TRACE002ABCD0123456789_TRACE003ABCD0123456789_TRACE004ABCD0123456789_TRACE005ABCD0123456789_TRACE006ABCD0123456789_TRACE007ABCD0123456789_TRACE008ABCD0123456789_TRACE009ABCD0123456789_TRACE010ABCD0123456789_TRACE011ABCD0123456789_TRACE012ABCD0123456789_TRACE013ABCD0123456789_TRACE014ABCD0123456789_TRACE015ABCD0123456789_TRACE016ABCD0123456789_TRACE017ABCD0123456789_TRACE018ABCD0123456789_TRACE019ABCD0123456789_TRACE020ABCD0123456789_TRACE021ABCD0123456789_TRACE022ABCD0123456789_TRACE023ABCD0123456789_TRACE024ABCD0123456789_TRACE025ABCD0123456789_TRACE026ABCD0123456789_TRACE027ABCD0123456789_TRACE028ABCD0123456789_TRACE029ABCD0123456789_TRACE030ABCD0123456789_TRACE031ABCD0123456789_TRACE032ABCD0123456789_TRACE033ABCD0123456789_TRACE034ABCD0123456789_TRACE035ABCD0123456789_TRACE036ABCD0123456789_TRACE037ABCD0123456789_TRACE038ABCD0123456789_TRACE039ABCD0123456789_TRACE040ABCD0123456789_TRACE041ABCD0123456789_TRACE042ABCD0123456789_TRACE043ABCD0123456789_TRACE044ABCD0123456789_TRACE045ABCD0123456789_TRACE046ABCD0123456789_TRACE047ABCD0123456789_TRACE048ABCD0123456789_TRACE049ABCD0123456789_TRACE050ABCD0123456789_TRACE051ABCD0123456789_TRACE052ABCD0123456789_TRACE053ABCD0123456789_TRACE054ABCD0123456789_TRACE055ABCD0123456789_TRACE056ABCD0123456789_TRACE057ABCD0123456789_TRACE058ABCD0123456789_TRACE059ABCD0123456789_TRACE060ABCD0123456789_TRACE061ABCD0123456789_TRACE062ABCD0123456789_TRACE063ABCD0123456789_TRACE064ABCD0123456789_TRACE065ABCD0123456789_TRACE066ABCD0123456789_TRACE067ABCD0123456789_TRACE068ABCD0123456789_TRACE069ABCD0123456789_TRACE070ABCD0123456789_TRACE071ABCD0123456789_TRACE072ABCD0123456789_TRACE073ABCD0123456789_TRACE074ABCD0123456789_TRACE075ABCD0123456789_TRACE076ABCD0123456789_TRACE077ABCD0123456789_TRACE078ABCD0123456789_TRACE079ABCD0123456789_TRACE080ABCD0123456789_TRACE081ABCD0123456789_TRACE082ABCD0123456789_TRACE083ABCD0123456789_TRACE084ABCD0123456789_TRACE085ABCD0123456789_TRACE086ABCD0123456789_TRACE087ABCD0123456789_TRACE088ABCD0123456789_TRACE089ABCD0123456789_TRACE090ABCD0123456789_TRACE091ABCD0123456789_TRACE092ABCD0123456789_TRACE093ABCD0123456789_TRACE094ABCD0123456789_TRACE095ABCD0123456789_TRACE096ABCD0123456789_TRACE097ABCD0123456789_TRACE098ABCD0123456789_TRACE099ABCD0123456789_TRACE100ABCD0123456789_TRACE101ABCD0123456789_TRACE102ABCD0123456789_TRACE103ABCD0123456789_TRACE104ABCD0123456789_TRACE105ABCD0123456789_TRACE106ABCD0123456789_TRACE107ABCD0123456789_TRACE108ABCD0123456789_TRACE109ABCD0123456789_TRACE110ABCD0123456789_TRACE111ABCD0123456789_TRACE112ABCD0123456789_TRACE113ABCD0123456789_TRACE114ABCD0123456789_TRACE115ABCD0123456789_TRACE116ABCD0123456789_TRACE117ABCD0123456789_TRACE118ABCD0123456789_TRACE119ABCD0123456789_TRACE120ABCD0123456789_TRACE121ABCD0123456789_TRACE122ABCD0123456789_TRACE123ABCD0123456789_TRACE124ABCD0123456789_TRACE125ABCD0123456789_TRACE126ABCD0123456789_TRACE127ABCD0123456789_TRACE128ABCD0123456789_TRACE129ABCD0123456789_TRACE130ABCD0123456789_TRACE131ABCD0123456789_TRACE132ABCD0123456789_TRACE133ABCD0123456789_TRACE134ABCD0123456789_TRACE135ABCD0123456789_TRACE136ABCD0123456789_TRACE137ABCD0123456789_TRACE138ABCD0123456789_TRACE139ABCD0123456789_TRACE140ABCD0123456789_TRACE141ABCD0123456789_TRACE142ABCD0123456789_TRACE143ABCD0123456789_TRACE144ABCD0123456789_TRACE145ABCD0123456789_TRACE146ABCD0123456789_TRACE147ABCD0123456789_TRACE148ABCD0123456789_TRACE149ABCD0123456789_TRACE150ABCD0123456789_TRACE151ABCD0123456789_TRACE152ABCD0123456789_TRACE153ABCD0123456789_TRACE154ABCD0123456789_TRACE155ABCD0123456789_TRACE156ABCD0123456789_TRACE157ABCD0123456789_TRACE158ABCD0123456789_TRACE159ABCD0123456789_TRACE160ABCD0123456789_TRACE161ABCD0123456789_TRACE162ABCD0123456789_TRACE163ABCD0123456789_TRACE164ABCD0123456789_TRACE165ABCD0123456789_TRACE166ABCD0123456789_TRACE167ABCD0123456789_TRACE168ABCD0123456789_TRACE169ABCD0123456789_TRACE170ABCD0123456789_TRACE171ABCD0123456789_TRACE172ABCD0123456789_TRACE173ABCD0123456789_TRACE174ABCD0123456789_TRACE175ABCD0123456789_TRACE176ABCD0123456789_TRACE177ABCD0123456789_TRACE178ABCD0123456789_TRACE179ABCD0123456789_TRACE180ABCD0123456789_TRACE181ABCD0123456789_TRACE182ABCD0123456789_TRACE183ABCD0123456789_TRACE184ABCD0123456789_TRACE185ABCD0123456789_TRACE186ABCD0123456789_TRACE187ABCD0123456789_TRACE188ABCD0123456789_TRACE189ABCD0123456789_TRACE190ABCD0123456789_TRACE191ABCD0123456789_TRACE192ABCD0123456789_TRACE193ABCD0123456789_TRACE194ABCD0123456789_TRACE195ABCD0123456789_TRACE196ABCD0123456789_TRACE197ABCD0123456789_TRACE198ABCD0123456789_TRACE199ABCD0123456789_TRACE200ABCD0123456789_TRACE201ABCD0123456789_TRACE202ABCD0123456789_TRACE203ABCD0123456789_TRACE204ABCD0123456789_TRACE205ABCD0123456789_TRACE206ABCD0123456789_TRACE207ABCD0123456789_TRACE208ABCD0123456789_TRACE209ABCD0123456789_TRACE210ABCD0123456789_TRACE211ABCD0123456789_TRACE212ABCD0123456789_TRACE213ABCD0123456789_TRACE214ABCD0123456789_TRACE215ABCD0123456789_TRACE216ABCD0123456789_TRACE217ABCD0123456789_TRACE218ABCD0123456789_TRACE219ABCD0123456789_TRACE220ABCD0123456789_TRACE221ABCD0123456789_TRACE222ABCD0123456789_TRACE223ABCD0123456789_TRACE224ABCD0123456789_TRACE225ABCD0123456789_TRACE226ABCD0123456789_TRACE227ABCD0123456789_TRACE228ABCD0123456789_TRACE229ABCD0123456789_TRACE230ABCD0123456789_TRACE231ABCD0123456789_TRACE232ABCD0123456789_TRACE233ABCD0123456789_TRACE234ABCD0123456789_TRACE235ABCD0123456789_TRACE236ABCD0123456789_TRACE237ABCD0123456789_TRACE238ABCD0123456789_TRACE239ABCD0123456789_TRACE240ABCD0123456789_TRACE241ABCD0123456789_TRACE242ABCD0123456789_TRACE243ABCD0123456789_TRACE244ABCD0123456789_TRACE245ABCD0123456789_TRACE246ABCD0123456789_TRACE247ABCD0123456789_TRACE248ABCD0123456789_TRACE249ABCD0123456789_TRACE250ABCD0123456789_TOKEN-END";

export const gates: Gate[] = [
  { id: "GATE-001", channel: "clock", minimum: 0, maximum: 2 },
  { id: "GATE-002", channel: "power", minimum: 75, maximum: 144 },
  { id: "GATE-003", channel: "quality", minimum: 82, maximum: 100 },
  { id: "GATE-004", channel: "relay", minimum: 25, maximum: 85 },
  { id: "GATE-005", channel: "clock", minimum: 0, maximum: 2 },
  { id: "GATE-006", channel: "power", minimum: 75, maximum: 144 },
  { id: "GATE-007", channel: "quality", minimum: 82, maximum: 100 },
  { id: "GATE-008", channel: "relay", minimum: 25, maximum: 85 },
  { id: "GATE-009", channel: "clock", minimum: 0, maximum: 2 },
  { id: "GATE-010", channel: "power", minimum: 75, maximum: 144 },
  { id: "GATE-011", channel: "quality", minimum: 82, maximum: 100 },
  { id: "GATE-012", channel: "relay", minimum: 25, maximum: 85 },
  { id: "GATE-013", channel: "clock", minimum: 0, maximum: 2 },
  { id: "GATE-014", channel: "power", minimum: 75, maximum: 144 },
  { id: "GATE-015", channel: "quality", minimum: 82, maximum: 100 },
  { id: "GATE-016", channel: "relay", minimum: 25, maximum: 85 },
  { id: "GATE-017", channel: "clock", minimum: 0, maximum: 3 },
  { id: "GATE-018", channel: "power", minimum: 75, maximum: 145 },
  { id: "GATE-019", channel: "quality", minimum: 82, maximum: 101 },
  { id: "GATE-020", channel: "relay", minimum: 25, maximum: 86 },
  { id: "GATE-021", channel: "clock", minimum: 0, maximum: 3 },
  { id: "GATE-022", channel: "power", minimum: 75, maximum: 145 },
  { id: "GATE-023", channel: "quality", minimum: 82, maximum: 101 },
  { id: "GATE-024", channel: "relay", minimum: 25, maximum: 86 },
  { id: "GATE-025", channel: "clock", minimum: 0, maximum: 3 },
  { id: "GATE-026", channel: "power", minimum: 75, maximum: 145 },
  { id: "GATE-027", channel: "quality", minimum: 82, maximum: 101 },
  { id: "GATE-028", channel: "relay", minimum: 25, maximum: 86 },
  { id: "GATE-029", channel: "clock", minimum: 0, maximum: 3 },
  { id: "GATE-030", channel: "power", minimum: 75, maximum: 145 },
  { id: "GATE-031", channel: "quality", minimum: 82, maximum: 101 },
  { id: "GATE-032", channel: "relay", minimum: 25, maximum: 86 },
  { id: "GATE-033", channel: "clock", minimum: 0, maximum: 4 },
  { id: "GATE-034", channel: "power", minimum: 75, maximum: 146 },
  { id: "GATE-035", channel: "quality", minimum: 82, maximum: 102 },
  { id: "GATE-036", channel: "relay", minimum: 25, maximum: 87 },
  { id: "GATE-037", channel: "clock", minimum: 0, maximum: 4 },
  { id: "GATE-038", channel: "power", minimum: 75, maximum: 146 },
  { id: "GATE-039", channel: "quality", minimum: 82, maximum: 102 },
  { id: "GATE-040", channel: "relay", minimum: 25, maximum: 87 },
  { id: "GATE-041", channel: "clock", minimum: 0, maximum: 4 },
  { id: "GATE-042", channel: "power", minimum: 75, maximum: 146 },
  { id: "GATE-043", channel: "quality", minimum: 82, maximum: 102 },
  { id: "GATE-044", channel: "relay", minimum: 25, maximum: 87 },
  { id: "GATE-045", channel: "clock", minimum: 0, maximum: 4 },
  { id: "GATE-046", channel: "power", minimum: 75, maximum: 146 },
  { id: "GATE-047", channel: "quality", minimum: 82, maximum: 102 },
  { id: "GATE-048", channel: "relay", minimum: 25, maximum: 87 },
  { id: "GATE-049", channel: "clock", minimum: 0, maximum: 5 },
  { id: "GATE-050", channel: "power", minimum: 75, maximum: 147 },
  { id: "GATE-051", channel: "quality", minimum: 82, maximum: 103 },
  { id: "GATE-052", channel: "relay", minimum: 25, maximum: 88 },
  { id: "GATE-053", channel: "clock", minimum: 0, maximum: 5 },
  { id: "GATE-054", channel: "power", minimum: 75, maximum: 147 },
  { id: "GATE-055", channel: "quality", minimum: 82, maximum: 103 },
  { id: "GATE-056", channel: "relay", minimum: 25, maximum: 88 },
  { id: "GATE-057", channel: "clock", minimum: 0, maximum: 5 },
  { id: "GATE-058", channel: "power", minimum: 75, maximum: 147 },
  { id: "GATE-059", channel: "quality", minimum: 82, maximum: 103 },
  { id: "GATE-060", channel: "relay", minimum: 25, maximum: 88 },
  { id: "GATE-061", channel: "clock", minimum: 0, maximum: 5 },
  { id: "GATE-062", channel: "power", minimum: 75, maximum: 147 },
  { id: "GATE-063", channel: "quality", minimum: 82, maximum: 103 },
  { id: "GATE-064", channel: "relay", minimum: 25, maximum: 88 },
  { id: "GATE-065", channel: "clock", minimum: 0, maximum: 6 },
  { id: "GATE-066", channel: "power", minimum: 75, maximum: 148 },
  { id: "GATE-067", channel: "quality", minimum: 82, maximum: 104 },
  { id: "GATE-068", channel: "relay", minimum: 25, maximum: 89 },
  { id: "GATE-069", channel: "clock", minimum: 0, maximum: 6 },
  { id: "GATE-070", channel: "power", minimum: 75, maximum: 148 },
  { id: "GATE-071", channel: "quality", minimum: 82, maximum: 104 },
  { id: "GATE-072", channel: "relay", minimum: 25, maximum: 89 },
  { id: "GATE-073", channel: "clock", minimum: 0, maximum: 6 },
  { id: "GATE-074", channel: "power", minimum: 75, maximum: 148 },
  { id: "GATE-075", channel: "quality", minimum: 82, maximum: 104 },
  { id: "GATE-076", channel: "relay", minimum: 25, maximum: 89 },
  { id: "GATE-077", channel: "clock", minimum: 0, maximum: 6 },
  { id: "GATE-078", channel: "power", minimum: 75, maximum: 148 },
  { id: "GATE-079", channel: "quality", minimum: 82, maximum: 104 },
  { id: "GATE-080", channel: "relay", minimum: 25, maximum: 89 },
  { id: "GATE-081", channel: "clock", minimum: 0, maximum: 7 },
  { id: "GATE-082", channel: "power", minimum: 75, maximum: 149 },
  { id: "GATE-083", channel: "quality", minimum: 82, maximum: 105 },
  { id: "GATE-084", channel: "relay", minimum: 25, maximum: 90 },
  { id: "GATE-085", channel: "clock", minimum: 0, maximum: 7 },
  { id: "GATE-086", channel: "power", minimum: 75, maximum: 149 },
  { id: "GATE-087", channel: "quality", minimum: 82, maximum: 105 },
  { id: "GATE-088", channel: "relay", minimum: 25, maximum: 90 },
  { id: "GATE-089", channel: "clock", minimum: 0, maximum: 7 },
  { id: "GATE-090", channel: "power", minimum: 75, maximum: 149 },
  { id: "GATE-091", channel: "quality", minimum: 82, maximum: 105 },
  { id: "GATE-092", channel: "relay", minimum: 25, maximum: 90 },
  { id: "GATE-093", channel: "clock", minimum: 0, maximum: 7 },
  { id: "GATE-094", channel: "power", minimum: 75, maximum: 149 },
  { id: "GATE-095", channel: "quality", minimum: 82, maximum: 105 },
  { id: "GATE-096", channel: "relay", minimum: 25, maximum: 90 },
  { id: "GATE-097", channel: "clock", minimum: 0, maximum: 8 },
  { id: "GATE-098", channel: "power", minimum: 75, maximum: 150 },
  { id: "GATE-099", channel: "quality", minimum: 82, maximum: 106 },
  { id: "GATE-100", channel: "relay", minimum: 25, maximum: 91 },
  { id: "GATE-101", channel: "clock", minimum: 0, maximum: 8 },
  { id: "GATE-102", channel: "power", minimum: 75, maximum: 150 },
  { id: "GATE-103", channel: "quality", minimum: 82, maximum: 106 },
  { id: "GATE-104", channel: "relay", minimum: 25, maximum: 91 },
  { id: "GATE-105", channel: "clock", minimum: 0, maximum: 8 },
  { id: "GATE-106", channel: "power", minimum: 75, maximum: 150 },
];

export function evaluate(gate: Gate, value: number): "pass" | "hold" {
  if (!Number.isFinite(value)) return "hold";
  return value >= gate.minimum && value <= gate.maximum ? "pass" : "hold";
}

export function summary(values: Record<string, number>) {
  const outcomes = gates.map(gate => ({
    id: gate.id,
    decision: evaluate(gate, values[gate.id]),
  }));
  return {
    pass: outcomes.filter(gate => gate.decision === "pass").length,
    hold: outcomes.filter(gate => gate.decision === "hold").length,
  };
}

export const runMetadata = {
  run: "trial-26",
  trace,
  total: gates.length,
}; // CODE-END-240
```

<!-- pagebreak -->

## One source line across pages {#long-prose}

The paragraph below is a single physical Markdown line. It should wrap across printed sheets with all 36 checkpoints in sequence. It starts at `PROSE01` and ends at `PROSE36`.

PROSE01. At the upper trail, the operator checks the station clock against the reference logger and records the signed offset in seconds. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE02. At the southern footbridge, the operator compares the relay queue with the archive manifest and records any sequence gaps before retrying. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE03. At the relay mast, the operator confirms that the weather shield is secure and that the enclosure seal remains clear of grit. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE04. At the bluff toe, the operator captures the battery reading while the relay is transmitting and again once it returns to idle. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE05. At the sheltered basin, the operator copies the observation to the shift ledger and compares the revision with the previous calibration record. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE06. At the outer shelf, the operator checks the sample count against the expected interval and writes down the duration of each interruption. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE07. At the upper trail, the operator checks the station clock against the reference logger and records the signed offset in seconds. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE08. At the southern footbridge, the operator compares the relay queue with the archive manifest and records any sequence gaps before retrying. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE09. At the relay mast, the operator confirms that the weather shield is secure and that the enclosure seal remains clear of grit. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE10. At the bluff toe, the operator captures the battery reading while the relay is transmitting and again once it returns to idle. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE11. At the sheltered basin, the operator copies the observation to the shift ledger and compares the revision with the previous calibration record. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE12. At the outer shelf, the operator checks the sample count against the expected interval and writes down the duration of each interruption. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE13. At the upper trail, the operator checks the station clock against the reference logger and records the signed offset in seconds. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE14. At the southern footbridge, the operator compares the relay queue with the archive manifest and records any sequence gaps before retrying. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE15. At the relay mast, the operator confirms that the weather shield is secure and that the enclosure seal remains clear of grit. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE16. At the bluff toe, the operator captures the battery reading while the relay is transmitting and again once it returns to idle. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE17. At the sheltered basin, the operator copies the observation to the shift ledger and compares the revision with the previous calibration record. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE18. At the outer shelf, the operator checks the sample count against the expected interval and writes down the duration of each interruption. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE19. At the upper trail, the operator checks the station clock against the reference logger and records the signed offset in seconds. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE20. At the southern footbridge, the operator compares the relay queue with the archive manifest and records any sequence gaps before retrying. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE21. At the relay mast, the operator confirms that the weather shield is secure and that the enclosure seal remains clear of grit. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE22. At the bluff toe, the operator captures the battery reading while the relay is transmitting and again once it returns to idle. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE23. At the sheltered basin, the operator copies the observation to the shift ledger and compares the revision with the previous calibration record. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE24. At the outer shelf, the operator checks the sample count against the expected interval and writes down the duration of each interruption. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE25. At the upper trail, the operator checks the station clock against the reference logger and records the signed offset in seconds. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE26. At the southern footbridge, the operator compares the relay queue with the archive manifest and records any sequence gaps before retrying. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE27. At the relay mast, the operator confirms that the weather shield is secure and that the enclosure seal remains clear of grit. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE28. At the bluff toe, the operator captures the battery reading while the relay is transmitting and again once it returns to idle. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE29. At the sheltered basin, the operator copies the observation to the shift ledger and compares the revision with the previous calibration record. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE30. At the outer shelf, the operator checks the sample count against the expected interval and writes down the duration of each interruption. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE31. At the upper trail, the operator checks the station clock against the reference logger and records the signed offset in seconds. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE32. At the southern footbridge, the operator compares the relay queue with the archive manifest and records any sequence gaps before retrying. A second operator checks the record against the shift ledger while the station remains in its normal recording state. PROSE33. At the relay mast, the operator confirms that the weather shield is secure and that the enclosure seal remains clear of grit. The reviewer keeps the original timestamp with the note so a later correction can be tied to the source observation. PROSE34. At the bluff toe, the operator captures the battery reading while the relay is transmitting and again once it returns to idle. Any missing fields stay open in the handover ledger until the incoming operator can repeat the same observation. PROSE35. At the sheltered basin, the operator copies the observation to the shift ledger and compares the revision with the previous calibration record. The crew records the station identifier, the reading before the change, and the value after the station settles. PROSE36. At the outer shelf, the operator checks the sample count against the expected interval and writes down the duration of each interruption. A second operator checks the record against the shift ledger while the station remains in its normal recording state.

<!-- dark-page -->

## Handover checklist {#handover}

> [!IMPORTANT]
> This page should use the dark treatment. Confirm that the checklist, photo, and links remain legible against the sheet.

::: columns
::: column
![Rocky tide pool with a sea star](north-coast/tide-pool.png) {width=full}

*The pool shelf is the first station on the next shift.*
:::
::: column
**Before the next shift**

- [x] Four stations recorded enough test samples.
- [x] The landscape schedule has a visible title and footnote area.
- [ ] Confirm all ten CSV charts appear in the PDF.
- [ ] Compare code line 101 with the continuation ending at line 240.

Use Find in Folio or search the exported PDF for the final checkpoints.
:::
:::

[Return to the commissioning brief](#brief) · [Back to the chart overview](#charts)

**HANDOVER-COMPLETE**

<!-- /dark-page -->

## Verification record {#verification}

The report uses two handover boundaries. The landscape schedule should be a wider sheet between portrait sections. The dark checklist should be followed by this portrait page with the standard palette.

| Check | Expected result |
| --- | --- |
| Navigation | Cover contents and inline links reach the named sections |
| Diagrams and charts | Six diagrams and ten charts remain inside their sheets |
| Code continuation | Numbers 101 through 240 run in sequence, including highlighted lines |
| Long code string | The wrapped trace on line 109 reaches `TOKEN-END` |
| Long prose | All 36 checkpoints appear in order before the dark checklist |
| Handover | `HANDOVER-COMPLETE` is present on the dark sheet |

The field-station staff can use the same checklist when exporting PDF and comparing it with the live preview. Inspect at least one diagram label, one colored code block, and the split prose paragraph at 100% zoom.
