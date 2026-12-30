import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { TicketWithSignature } from '../types';

export type PdfFormat = 'a4' | 'thermal80';

export async function generateTicketPdf(
  data: TicketWithSignature,
  qrString: string,
  format: PdfFormat
): Promise<Buffer> {
  const qrBuffer = await QRCode.toBuffer(qrString, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 4,
    width: format === 'thermal80' ? 160 : 180,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });

  return new Promise<Buffer>((resolve, reject) => {
    const isThermal = format === 'thermal80';
    const width = isThermal ? 226.77 : 595.28;
    const height = isThermal ? 520 : 841.89;

    const doc = new PDFDocument({
      size: [width, height],
      margin: isThermal ? 14 : 40,
      info: {
        Title: `RailGuard Ticket ${data.ticket.serialNo}`,
        Author: 'RailGuard Prototype',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const margin = isThermal ? 14 : 40;
    const contentWidth = width - margin * 2;

    // Subtle guilloche wave pattern behind text area only (never behind QR)
    doc.save();
    doc.lineWidth(0.5);
    doc.strokeColor('#E2E8F0');
    const textAreaTop = isThermal ? 45 : 85;
    for (let i = 0; i < 5; i++) {
      doc.moveTo(margin, textAreaTop + i * 32);
      for (let x = margin; x <= width - margin; x += 12) {
        const y = textAreaTop + i * 32 + Math.sin(x * 0.08 + i) * 6;
        doc.lineTo(x, y);
      }
      doc.stroke();
    }
    doc.restore();

    // Header
    doc
      .font('Helvetica-Bold')
      .fontSize(isThermal ? 8 : 11)
      .fillColor('#991B1B')
      .text('PROTOTYPE - NOT VALID FOR TRAVEL', margin, margin, {
        width: contentWidth,
        align: 'center',
      });

    doc
      .font('Helvetica-Bold')
      .fontSize(isThermal ? 12 : 18)
      .fillColor('#0F172A')
      .text('RAILGUARD DIGITAL TICKET', {
        width: contentWidth,
        align: 'center',
      });

    doc.moveDown(0.5);

    const { ticket, sig } = data;
    const details = [
      ['Serial No', ticket.serialNo],
      ['Verification Code', sig.verificationCode],
      ['Booking Ref', ticket.bookingRef],
      ['Passenger', ticket.passengerRef],
      ['Train', `${ticket.trainNo} - ${ticket.trainName}`],
      ['Route', `${ticket.sourceCode} -> ${ticket.destinationCode}`],
      ['Journey Date', ticket.journeyDate],
      ['Class / Coach / Seat', `${ticket.travelClass} / ${ticket.coach} / ${ticket.seat || 'N/A'}`],
      ['Fare (INR)', `${(ticket.farePaise / 100).toFixed(2)}`],
      ['Status', ticket.status],
    ];

    doc.font('Helvetica').fontSize(isThermal ? 8 : 11).fillColor('#1E293B');
    for (const [label, value] of details) {
      doc.font('Helvetica-Bold').text(`${label}: `, { continued: true });
      doc.font('Helvetica').text(value);
    }

    doc.moveDown(1);

    // Clear white quiet zone box for QR code (no guilloche behind QR)
    const qrSize = isThermal ? 140 : 170;
    const qrX = (width - qrSize) / 2;
    const qrY = doc.y + 4;

    doc.save();
    doc.rect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20).fill('#FFFFFF');
    doc.restore();

    doc.image(qrBuffer, qrX, qrY, { width: qrSize, height: qrSize });

    doc
      .font('Helvetica')
      .fontSize(isThermal ? 7 : 9)
      .fillColor('#475569')
      .text(`Code: ${sig.verificationCode} | Key: ${sig.kid}`, margin, qrY + qrSize + 14, {
        width: contentWidth,
        align: 'center',
      });

    doc.end();
  });
}
