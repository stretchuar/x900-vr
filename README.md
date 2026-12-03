# X900 plant simulator

Live:
- 3D / VR: https://stretchuar.github.io/x900-vr/
- 2D plan: https://stretchuar.github.io/x900-vr/plan.html

## Steering it
Everything comes from **X900_Simulator_Config.xlsx**, the control workbook. Its START sheet explains each step.

1. Edit the workbook. Usually that means picking a scenario on Control, then working in Scenarios, Overrides, PlanRules, Demand, MachineCalendar, Machines and Routing.
2. Replace `X900_Simulator_Config.xlsx` in this repo: **Add file > Upload files**, drop the file, then **Commit**.
3. About a minute later the 2D view, the 3D view and the Quest all use it.

To try a change without uploading, use **Load / Try a local workbook** in either view. It stays in that browser until you choose **Use site workbook**.

## Source (`src/`)
| File | What it is |
|---|---|
| `template3d.html`, `template2d.html` | The two pages |
| `sim.js` | The shift / week simulator |
| `xcfg.js` | Scenario layer: reads the workbook, applies the scenario, generates plan and demand, runs the checks and the results |
| `data/` | Layout data: machine dimension set, plan linework, example boards, the fallback copy of the workbook |
| `build.py` | Builds `index.html` and `plan.html`: `python3 src/build.py` (needs node and `xlsx@0.18.5` to refresh the fallback copy) |
| `workbook/make_v2.py` | One-off script that turned the v1 workbook into the v2 control workbook. The workbook itself is now the master. |
| `test/run.js` | Runs every scenario in node: `node src/test/run.js all` |
