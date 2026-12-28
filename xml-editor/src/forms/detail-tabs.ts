export type DetailSide = "server" | "client";
export function nextDetailSide(current: DetailSide, key: string): DetailSide | null {
  if (key === "Home") return "server";
  if (key === "End") return "client";
  if (key === "ArrowLeft" || key === "ArrowRight") return current === "server" ? "client" : "server";
  return null;
}
