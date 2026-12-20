// Seeds PostgreSQL with fake development data. Never run this in production.
import 'dotenv/config'
import { prisma } from '../src/lib/prisma'
import { hashPassword, generateTempPassword } from '../src/lib/password'

if (process.env.NODE_ENV === 'production' || process.env.SEED_DEV_DATA !== 'true') {
  console.error('Refusing to seed data. Set SEED_DEV_DATA=true only for an intentional development reset.')
  process.exitCode = 1
} else {
  seed().catch((error) => {
    console.error(error)
    process.exitCode = 1
  }).finally(async () => {
    await prisma.$disconnect()
  })
}

async function seed() {
  const admin = await prisma.user.findFirst({ where: { role: 'admin' } })
  if (!admin) throw new Error('No admin account found. Run `npm run bootstrap:admin` first.')

  const tenantPassword = process.env.SEED_TENANT_PASSWORD || generateTempPassword()
  const tenantPasswordHash = await hashPassword(tenantPassword)

  await prisma.$transaction(async (tx) => {
    await tx.reminder.deleteMany()
    await tx.notification.deleteMany()
    await tx.payment.deleteMany()
    await tx.rentCharge.deleteMany()
    await tx.lease.deleteMany()
    await tx.maintenanceRequest.deleteMany()
    await tx.passwordResetToken.deleteMany()
    await tx.accountInvitation.deleteMany()
    await tx.announcement.deleteMany()
    await tx.calendarEvent.deleteMany()
    await tx.user.deleteMany({ where: { role: 'tenant' } })
    await tx.unit.deleteMany()

    const unitDefinitions = [
      { unitNumber: 'A-101', floor: '1', sizeSqft: 420, monthlyRent: 1200, status: 'occupied' },
      { unitNumber: 'A-102', floor: '1', sizeSqft: 380, monthlyRent: 1100, status: 'occupied' },
      { unitNumber: 'B-201', floor: '2', sizeSqft: 560, monthlyRent: 1600, status: 'occupied' },
      { unitNumber: 'B-202', floor: '2', sizeSqft: 540, monthlyRent: 1550, status: 'maintenance' },
      { unitNumber: 'B-204', floor: '2', sizeSqft: 560, monthlyRent: 1600, status: 'occupied' },
      { unitNumber: 'C-301', floor: '3', sizeSqft: 700, monthlyRent: 2100, status: 'occupied' },
      { unitNumber: 'C-302', floor: '3', sizeSqft: 680, monthlyRent: 2000, status: 'vacant' },
      { unitNumber: 'C-310', floor: '3', sizeSqft: 720, monthlyRent: 2150, status: 'occupied' },
    ]
    await tx.unit.createMany({ data: unitDefinitions })
    const units = await tx.unit.findMany()
    const unitByNumber = new Map(units.map((unit) => [unit.unitNumber, unit]))

    const tenantDefinitions = [
      { name: 'Jane Cooper', email: 'jane.cooper@example.com', phone: '+1 (555) 010-1234', unitNumber: 'A-101', leaseStart: '2025-02-01', leaseEnd: '2026-01-31', monthlyRent: 1200, rentStatus: 'paid', status: 'active' },
      { name: 'Devon Lane', email: 'devon.lane@example.com', phone: '+1 (555) 010-2345', unitNumber: 'A-102', leaseStart: '2025-05-15', leaseEnd: '2026-05-14', monthlyRent: 1100, rentStatus: 'due', status: 'active' },
      { name: 'Wade Warren', email: 'wade.warren@example.com', phone: '+1 (555) 010-3456', unitNumber: 'B-201', leaseStart: '2024-11-01', leaseEnd: '2025-10-31', monthlyRent: 1600, rentStatus: 'overdue', status: 'active' },
      { name: 'Esther Howard', email: 'esther.howard@example.com', phone: '+1 (555) 010-4567', unitNumber: 'B-204', leaseStart: '2025-03-01', leaseEnd: '2026-02-28', monthlyRent: 1600, rentStatus: 'paid', status: 'active' },
      { name: 'Cameron Williamson', email: 'cameron.williamson@example.com', phone: '+1 (555) 010-5678', unitNumber: 'C-301', leaseStart: '2025-07-01', leaseEnd: '2026-06-30', monthlyRent: 2100, rentStatus: 'paid', status: 'active' },
      { name: 'Guy Hawkins', email: 'guy.hawkins@example.com', phone: '+1 (555) 010-6789', unitNumber: 'C-310', leaseStart: '2024-08-01', leaseEnd: '2025-07-31', monthlyRent: 2150, rentStatus: 'due', status: 'inactive' },
    ] as const

    const tenants = new Map<string, { id: string; name: string; unitId: string; unitNumber: string }>()
    const charges = new Map<string, { id: string }>()
    for (const definition of tenantDefinitions) {
      const unit = unitByNumber.get(definition.unitNumber)
      if (!unit) throw new Error(`Missing seed unit ${definition.unitNumber}`)
      const tenant = await tx.user.create({
        data: {
          name: definition.name,
          email: definition.email,
          passwordHash: tenantPasswordHash,
          role: 'tenant',
          phone: definition.phone,
          unitId: unit.id,
          unitNumber: definition.unitNumber,
          status: definition.status,
          accountStatus: 'active',
          mustChangePassword: false,
        },
      })
      await tx.unit.update({
        where: { id: unit.id },
        data: { tenantId: tenant.id, tenantName: tenant.name },
      })
      const lease = await tx.lease.create({
        data: {
          tenantId: tenant.id,
          unitId: unit.id,
          startDate: definition.leaseStart,
          endDate: definition.leaseEnd,
          rentAmount: definition.monthlyRent,
          rentDueDay: 1,
          status: 'active',
        },
      })
      const charge = await tx.rentCharge.create({
        data: {
          tenantId: tenant.id,
          unitId: unit.id,
          leaseId: lease.id,
          period: '2026-07',
          amount: definition.monthlyRent,
          dueDate: '2026-07-01',
          status: definition.rentStatus,
        },
      })
      tenants.set(definition.email, { id: tenant.id, name: tenant.name, unitId: unit.id, unitNumber: unit.unitNumber })
      charges.set(definition.email, charge)
    }

    const tenant = (email: string) => {
      const result = tenants.get(email)
      if (!result) throw new Error(`Missing seed tenant ${email}`)
      return result
    }
    const unit = (unitNumber: string) => {
      const result = unitByNumber.get(unitNumber)
      if (!result) throw new Error(`Missing seed unit ${unitNumber}`)
      return result
    }
    const charge = (email: string) => {
      const result = charges.get(email)
      if (!result) throw new Error(`Missing seed rent charge ${email}`)
      return result
    }

    await tx.payment.createMany({
      data: [
        { tenantId: tenant('jane.cooper@example.com').id, tenantName: 'Jane Cooper', unitId: unit('A-101').id, unitNumber: 'A-101', rentChargeId: charge('jane.cooper@example.com').id, amount: 1200, method: 'gateway', status: 'paid', date: '2026-07-01' },
        { tenantId: tenant('devon.lane@example.com').id, tenantName: 'Devon Lane', unitId: unit('A-102').id, unitNumber: 'A-102', rentChargeId: charge('devon.lane@example.com').id, amount: 1100, method: 'gateway', status: 'pending', date: '2026-07-28' },
        { tenantId: tenant('wade.warren@example.com').id, tenantName: 'Wade Warren', unitId: unit('B-201').id, unitNumber: 'B-201', amount: 1600, method: 'bank_transfer', status: 'failed', date: '2026-07-15', note: 'Bank declined the transfer, tenant notified.', recordedBy: admin.id },
        { tenantId: tenant('esther.howard@example.com').id, tenantName: 'Esther Howard', unitId: unit('B-204').id, unitNumber: 'B-204', rentChargeId: charge('esther.howard@example.com').id, amount: 1600, method: 'gateway', status: 'paid', date: '2026-07-02' },
        { tenantId: tenant('cameron.williamson@example.com').id, tenantName: 'Cameron Williamson', unitId: unit('C-301').id, unitNumber: 'C-301', rentChargeId: charge('cameron.williamson@example.com').id, amount: 2100, method: 'cash', status: 'paid', date: '2026-07-03', note: 'Paid in person at the office.', recordedBy: admin.id },
        { tenantId: tenant('guy.hawkins@example.com').id, tenantName: 'Guy Hawkins', unitId: unit('C-310').id, unitNumber: 'C-310', amount: 2150, method: 'check', status: 'pending', date: '2026-07-30', recordedBy: admin.id },
        { tenantId: tenant('jane.cooper@example.com').id, tenantName: 'Jane Cooper', unitId: unit('A-101').id, unitNumber: 'A-101', amount: 1200, method: 'gateway', status: 'paid', date: '2026-06-01' },
        { tenantId: tenant('wade.warren@example.com').id, tenantName: 'Wade Warren', unitId: unit('B-201').id, unitNumber: 'B-201', amount: 1600, method: 'gateway', status: 'paid', date: '2026-06-01' },
      ],
    })

    await tx.maintenanceRequest.createMany({
      data: [
        { tenantId: tenant('jane.cooper@example.com').id, tenantName: 'Jane Cooper', unitId: unit('A-101').id, unitNumber: 'A-101', title: 'Leaking kitchen faucet', description: 'The faucet has been dripping steadily for two days.', status: 'open', priority: 'medium', images: [{ url: 'https://placehold.co/640x480?text=Maintenance+Photo', publicId: 'seed-placeholder-1' }] },
        { tenantId: tenant('wade.warren@example.com').id, tenantName: 'Wade Warren', unitId: unit('B-201').id, unitNumber: 'B-201', title: 'AC not cooling', description: 'Unit blows warm air, checked filter already.', status: 'in_progress', priority: 'high', images: [{ url: 'https://placehold.co/640x480?text=Maintenance+Photo', publicId: 'seed-placeholder-2' }], notes: 'Technician scheduled for Aug 5.' },
        { tenantId: tenant('esther.howard@example.com').id, tenantName: 'Esther Howard', unitId: unit('B-204').id, unitNumber: 'B-204', title: 'Broken window latch', description: 'Latch on the west-facing window won’t catch.', status: 'resolved', priority: 'low', images: [{ url: 'https://placehold.co/640x480?text=Maintenance+Photo', publicId: 'seed-placeholder-3' }], notes: 'Latch replaced.', resolvedAt: '2026-07-12' },
        { tenantId: tenant('cameron.williamson@example.com').id, tenantName: 'Cameron Williamson', unitId: unit('C-301').id, unitNumber: 'C-301', title: 'Flickering hallway light', description: 'Light outside the unit flickers intermittently.', status: 'open', priority: 'low', images: [{ url: 'https://placehold.co/640x480?text=Maintenance+Photo', publicId: 'seed-placeholder-4' }] },
        { tenantId: tenant('guy.hawkins@example.com').id, tenantName: 'Guy Hawkins', unitId: unit('C-310').id, unitNumber: 'C-310', title: 'Clogged drain', description: 'Bathroom sink drains very slowly.', status: 'in_progress', priority: 'medium', images: [{ url: 'https://placehold.co/640x480?text=Maintenance+Photo', publicId: 'seed-placeholder-5' }], notes: 'Plumber snaked the drain, monitoring.' },
        { tenantId: tenant('devon.lane@example.com').id, tenantName: 'Devon Lane', unitId: unit('A-102').id, unitNumber: 'A-102', title: 'Door lock sticking', description: 'Front door lock is hard to turn, may need lubrication or replacement.', status: 'resolved', priority: 'medium', images: [{ url: 'https://placehold.co/640x480?text=Maintenance+Photo', publicId: 'seed-placeholder-6' }], notes: 'Lock lubricated and tested.', resolvedAt: '2026-07-06' },
      ],
    })

    const allAnnouncements = await Promise.all([
      tx.announcement.create({ data: { title: 'Water shutoff scheduled for Aug 6', body: 'Water will be shut off plaza-wide from 9am to 1pm for routine maintenance.', important: true, audience: 'all', author: 'Admin' } }),
      tx.announcement.create({ data: { title: 'Reminder: rent due Aug 1', body: 'This is a friendly reminder that rent is due on the 1st of the month.', important: false, audience: 'all', author: 'Admin' } }),
      tx.announcement.create({ data: { title: 'Elevator maintenance in B block', body: 'The elevator serving B block will be out of service Aug 3–4.', important: true, audience: 'selected', author: 'Admin' } }),
    ])
    await tx.announcementAudience.createMany({
      data: [
        { announcementId: allAnnouncements[2].id, tenantId: tenant('wade.warren@example.com').id },
        { announcementId: allAnnouncements[2].id, tenantId: tenant('esther.howard@example.com').id },
      ],
    })

    await tx.reminder.create({ data: { title: 'Rent due reminder', message: 'Your rent payment is due in 3 days.', type: 'automatic', target: 'everyone', targetLabel: 'All tenants', scheduledFor: '2026-07-29', status: 'sent' } })
    await tx.reminder.create({
      data: {
        title: 'Lease renewal approaching',
        message: 'Your lease renews in 30 days — contact the office with questions.',
        type: 'automatic',
        target: 'tenant',
        targetLabel: 'Wade Warren',
        scheduledFor: '2026-08-01',
        status: 'scheduled',
        targets: { create: { tenantId: tenant('wade.warren@example.com').id } },
      },
    })
    await tx.reminder.create({
      data: {
        title: 'Overdue rent follow-up',
        message: 'Your rent payment is overdue, please settle it as soon as possible.',
        type: 'manual',
        target: 'tenant',
        targetLabel: 'Wade Warren',
        scheduledFor: '2026-07-20',
        status: 'sent',
        targets: { create: { tenantId: tenant('wade.warren@example.com').id } },
      },
    })
    await tx.reminder.create({
      data: {
        title: 'B block elevator outage',
        message: 'Reminder: the elevator will be out of service Aug 3–4.',
        type: 'manual',
        target: 'group',
        targetLabel: 'Wade Warren, Esther Howard',
        scheduledFor: '2026-08-02',
        status: 'scheduled',
        targets: { create: [
          { tenantId: tenant('wade.warren@example.com').id },
          { tenantId: tenant('esther.howard@example.com').id },
        ] },
      },
    })
    await tx.reminder.create({ data: { title: 'Payment gateway maintenance', message: 'The payment gateway will be briefly unavailable tonight.', type: 'manual', target: 'everyone', targetLabel: 'All tenants', scheduledFor: '2026-07-18', status: 'failed' } })

    await tx.notification.createMany({
      data: [
        { audience: 'tenant', recipientId: tenant('jane.cooper@example.com').id, type: 'payment', title: 'Payment received', body: 'Your payment was processed.', date: '2026-07-01', read: false },
        { audience: 'tenant', recipientId: tenant('wade.warren@example.com').id, type: 'maintenance', title: 'Request update', body: 'Technician scheduled.', date: '2026-07-12', read: true },
        { audience: 'admin', type: 'payment', title: 'Payment received from Jane Cooper', body: '$1,200 paid via gateway.', date: '2026-07-01', read: false },
        { audience: 'admin', type: 'maintenance', title: 'New maintenance request', body: 'Wade Warren reported: AC not cooling.', date: '2026-07-25', read: false },
        { audience: 'admin', type: 'reminder', title: 'Reminder sent', body: 'Rent due reminder sent to all tenants.', date: '2026-07-29', read: true },
      ],
    })
  })

  console.log('Seed complete. Sample logins:')
  console.log(`  ${admin.email} (bootstrapped separately via npm run bootstrap:admin)`)
  console.log(`  jane.cooper@example.com / ${tenantPassword}`)
}
