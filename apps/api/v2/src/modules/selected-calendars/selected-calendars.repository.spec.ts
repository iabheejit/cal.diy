import { SelectedCalendarsRepository } from "@/modules/selected-calendars/selected-calendars.repository";

describe("SelectedCalendarsRepository.removeUserSelectedCalendar", () => {
  const setup = (records: { id: string }[]) => {
    const selectedCalendar = { findMany: jest.fn().mockResolvedValue(records), deleteMany: jest.fn() };
    const prisma = { prisma: { selectedCalendar } } as unknown as ConstructorParameters<
      typeof SelectedCalendarsRepository
    >[0];
    return { selectedCalendar, repository: new SelectedCalendarsRepository(prisma, prisma as never) };
  };

  it("removes every duplicate of the calendar", async () => {
    const { selectedCalendar, repository } = setup([{ id: "a" }, { id: "b" }]);

    await expect(repository.removeUserSelectedCalendar(1, "google_calendar", "cal")).resolves.toEqual({
      id: "a",
    });
    expect(selectedCalendar.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a", "b"] } } });
  });

  it("fails when the calendar is not selected", async () => {
    const { selectedCalendar, repository } = setup([]);

    await expect(repository.removeUserSelectedCalendar(1, "google_calendar", "cal")).rejects.toThrow();
    expect(selectedCalendar.deleteMany).not.toHaveBeenCalled();
  });
});
