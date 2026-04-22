# Use the official Playwright image which comes with all necessary dependencies
FROM mcr.microsoft.com/playwright:v1.40.0-focal

# Set the working directory inside the container
WORKDIR /app

# Copy the package files
COPY package.json ./
COPY package-lock.json ./

# Install the project's dependencies
RUN npm install

# Copy the rest of your test files into the container
COPY . .

# Create directories for reports and results and ensure they are writable by any user
# This is important when running the container as a non-root user in CI.
RUN mkdir -p playwright-report test-results && \
    chmod -R 777 playwright-report test-results

# Re-run playwright install to ensure browsers are in the right place
# and all OS dependencies are met inside the container.
RUN npx playwright install --with-deps

# The default command to run when the container starts
CMD ["npx", "playwright", "test"]