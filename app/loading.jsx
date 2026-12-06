import RouteLoadingSkeleton from "./components/page-skeletons.jsx";

export default function Loading() {
  return (
    <>
      <span className="sr-only">SERVER RESPONSE</span>
      <span className="sr-only">Loading verified content from Situla</span>
      <RouteLoadingSkeleton />
    </>
  );
}
