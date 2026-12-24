      - name: Run Regression Pipeline
        id: regression
        env:
          TEST_ENV: prod
        run: npm run pipeline:regression

      - name: Run Authentication Pipeline
        id: authentication
        if: always()
        env:
          TEST_ENV: prod
        run: npm run pipeline:authentication
