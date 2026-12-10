interface BusyBarInputEvent {
  key: string;
  action: string;
  delta?: number;
}

declare function listen(type: "input", handler: (event: BusyBarInputEvent) => void): () => void;
