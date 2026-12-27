"""Metadata shared by readers of the packed trajectory corpus."""

VELOCITY_BATCH_SIZE = 1024
AV2_FIRST_FRAME = 5
AV2_STOP_FRAME = 106
AV2_FRAMES = AV2_STOP_FRAME - AV2_FIRST_FRAME
AV2_TIME_START_S = AV2_FIRST_FRAME / 10
WINDOW_STRIDE_S = 1


def action_frame_range(manifest):
    """Return the half-open range supported by the stored action estimates."""
    frames = manifest["frames"]
    start, end = manifest.get("action_frame_range", [0, frames])
    if type(start) is not int or type(end) is not int or not 0 <= start < end <= frames:
        raise ValueError("Invalid action frame range")
    return start, end
