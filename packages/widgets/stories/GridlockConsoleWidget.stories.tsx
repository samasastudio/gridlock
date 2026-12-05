import type { ComponentType } from "react";
import {
  WorkspaceLayoutSchema,
  type WorkspaceLayout,
} from "@samasastudio/gridlock-core/schemas";
import {
  GridlockConsoleWidget,
  type GridlockConsoleWidgetProps,
} from "../src/index.ts";
import {
  DEFAULT_BRIEF_NODES,
  STORY_FRAME_ASSET_OVERRIDES,
} from "./workspace-card-fixtures.ts";

export interface StoryMeta<TProps> {
  title: string;
  component: ComponentType<TProps>;
  tags?: readonly string[];
}

export interface StoryObj<TProps> {
  args: TProps;
}

const MULTI_PANEL_WORKSPACE: WorkspaceLayout = WorkspaceLayoutSchema.parse({
  version: 1,
  generatedAt: "2026-11-20T12:00:00.000Z",
  isEmpty: false,
  nodes: [...DEFAULT_BRIEF_NODES],
});

const EMPTY_MATCH_WORKSPACE: WorkspaceLayout = WorkspaceLayoutSchema.parse({
  version: 1,
  generatedAt: "2026-11-20T12:05:00.000Z",
  isEmpty: true,
  nodes: [],
});

const consoleWidgetMeta: StoryMeta<GridlockConsoleWidgetProps> = {
  title: "Gridlock/Seam 4/GridlockConsoleWidget",
  component: GridlockConsoleWidget,
  tags: ["autodocs"],
};

export default consoleWidgetMeta;

export const IdleCommandBar: StoryObj<GridlockConsoleWidgetProps> = {
  args: {
    theme: "diurnal",
  },
};

export const MultiPanelWorkspaceDiurnal: StoryObj<GridlockConsoleWidgetProps> = {
  args: {
    initialLayout: MULTI_PANEL_WORKSPACE,
    assetUrlOverrides: STORY_FRAME_ASSET_OVERRIDES,
    theme: "diurnal",
  },
};

export const MultiPanelWorkspaceNocturnal: StoryObj<GridlockConsoleWidgetProps> = {
  args: {
    initialLayout: MULTI_PANEL_WORKSPACE,
    assetUrlOverrides: STORY_FRAME_ASSET_OVERRIDES,
    theme: "nocturnal",
  },
};

export const EmptyMatchWorkspace: StoryObj<GridlockConsoleWidgetProps> = {
  args: {
    initialLayout: EMPTY_MATCH_WORKSPACE,
    theme: "diurnal",
  },
};

export const LiveInvestigationConsole: StoryObj<GridlockConsoleWidgetProps> = {
  args: {
    apiBaseUrl: "",
    theme: "diurnal",
  },
};
