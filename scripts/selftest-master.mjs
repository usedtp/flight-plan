/* Flight Plan self-test helper shared by the movement and goal steps. */
/** The table-rules master switch through its API (0.3.0+), which also sets every module's allow key; older hubs get the setting. */
export const setMaster = (hub, value) => (typeof hub.setAllowed === "function" ? hub.setAllowed(value, { notice: "none" }) : game.settings.set("table-rules", "allowHouseRules", value));
